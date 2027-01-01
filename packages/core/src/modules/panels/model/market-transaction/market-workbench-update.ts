import { join } from 'node:path';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import { runtimeNodePath } from '@dsh-workbench/shared/host-internal/runtime';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import type {
  BundleManager,
  EnvSupplyPort,
  InstalledModule,
  ProfilePackage,
  SupplyPort,
} from '@dsh-workbench/shared/host-internal/adapters';
import type { SelfUpdateRequest, SelfUpdateStart } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleInstallOutcome } from './market-types';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { effectiveRegistryOf } from '@/shared/api/host/market/effective-registry';
import {
  migrateWorkbench,
  type MigrationRunInput,
  type MigrationRunResult,
} from '@/shared/api/host/migrate/migrate-workbench';
import { dismissFollowUp } from '@/shared/api/host/migrate/follow-up-dismiss';

export const UNPROBED_VERSION_PROBLEM =
  '这次没探到源上的版本（可能是网络问题，也可能源上还没有这个版本），先不更新；稍后重试，或到模块市场页点「重新检查」。';

export interface WorkbenchReleaseInput {
  readonly pkg: string;
  readonly seam: Seam;
  readonly registry: string;
  readonly version: string;
}

export async function resolveWorkbenchReleasePackages(
  supply: Pick<EnvSupplyPort, 'missingReleaseParts'>,
  input: WorkbenchReleaseInput,
): Promise<readonly string[]> {
  const check = await supply.missingReleaseParts({
    seam: input.seam,
    name: input.pkg,
    registry: input.registry,
    version: input.version,
    force: true,
    rootReady: true,
  });
  if (check.missing.length > 0) {
    throw new Error(
      `源上已有 ${input.pkg}@${input.version}，但这次发布还不完整：${check.missing.join('、')} 在这个版本上仍然拉不到。安装后会缺少依赖，稍后重试；模块市场页的「重新检查」会重新探测。`,
    );
  }
  if (check.unconfirmed.length > 0) {
    throw new Error(
      `源上已有 ${input.pkg}@${input.version}，但这次没探通 ${check.unconfirmed.join('、')}（超时或网络问题，不代表源上尚未发布完整）。先不更新，稍后再试；模块市场页的「重新检查」会重新探测。`,
    );
  }
  return check.packages;
}

export interface WorkbenchUpdateDeps {
  readonly asked: string;
  readonly workbench?: ((pkg: string) => ProfilePackage | undefined) | undefined;
  readonly seam?: Seam | undefined;
  readonly installed?: ((pkg: string) => InstalledModule) | undefined;
  readonly dshHome?: (() => string) | undefined;
  readonly profileDir?: string | null | undefined;
  readonly profileRegistry?: (() => Promise<string | undefined>) | undefined;
  readonly profileName?: (() => string | null) | undefined;
  readonly selfUpdate?:
    | ((request: SelfUpdateRequest, onError: (message: string) => void) => SelfUpdateStart)
    | undefined;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
  readonly running?: string | undefined;
  readonly dshVersion?: (() => string | undefined) | undefined;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
  readonly supply: SupplyPort;
  readonly manager?: BundleManager | undefined;
}

export async function updateWorkbenchOnce(deps: WorkbenchUpdateDeps): Promise<BundleInstallOutcome> {
  const supply = deps.supply;
  const asked = deps.asked.trim();
  const target = asked === '' ? PLUGIN_ID : asked;
  if (target !== PLUGIN_ID) {
    throw new Error(`这里只更新工作台自身（${PLUGIN_ID}），不支持 ${target}`);
  }
  const read = deps.workbench?.(target);
  if (read === undefined) {
    throw new Error(`读不到这份工作台配置中安装的 ${target}，无法判断安装的是哪一份，更新无法进行。`);
  }
  if (read.local === true) {
    throw new Error('这份工作台是从源码目录安装的（开发副本），不从源上更新。');
  }
  const seam = deps.seam;
  const registry = await effectiveRegistryOf({
    pkg: read.pkg,
    profileDir: deps.profileDir,
    installed: read,
    managerDefault: deps.profileRegistry ?? (async () => undefined),
  });
  const askedLatest =
    seam === undefined || registry === undefined
      ? undefined
      : await supply.env.latestVersion({
          seam,
          name: read.pkg,
          registry,
          force: true,
          prereleaseChannels: deps.readPrereleaseChannels(),
        });
  if (askedLatest !== undefined && registry !== undefined && deps.manager?.listVersions !== undefined) {
    const listed = await deps.manager.listVersions(read.pkg, registry).catch(() => null);
    const entry =
      listed?.status === 'listed' ? listed.versions.find((one) => one.version === askedLatest) : undefined;
    if (entry?.incompatible !== undefined) {
      const need = Object.entries(entry.incompatible.requirements)
        .map(([name, range]) => `${name} ${range}`)
        .join('、');
      throw new Error(
        `源上 ${read.pkg}@${askedLatest} 要求 ${need === '' ? '更高的 dsh' : need}，当前运行的是 dsh ${entry.incompatible.runtimeVersion}。先升级 dsh，再更新工作台。`,
      );
    }
  }
  if (askedLatest !== undefined && supply.modules.isNewerVersion(read.version, askedLatest)) {
    throw new Error(
      `这次探到的源上版本是 ${askedLatest}，比已装的 ${read.version} 还旧 —— 可能是探测没探全，先不更新；稍后重试或点「重新检查」。`,
    );
  }
  const home = deps.dshHome?.();
  const profile = deps.profileName?.();
  if (home === undefined || profile === undefined || profile === null) {
    throw new Error('读不到 DSH_HOME 或工作台配置名称；自更新需要在外部进程运行，无法继续。');
  }
  if (seam === undefined || registry === undefined || askedLatest === undefined) {
    throw new Error(UNPROBED_VERSION_PROBLEM);
  }
  const packages = await resolveWorkbenchReleasePackages(supply.env, { pkg: read.pkg, seam, registry, version: askedLatest });
  const targetVersion = askedLatest;
  if (targetVersion === read.version && deps.running !== undefined && deps.running !== read.version) {
    throw new Error('这个版本已经安装完成，先重启工作台再更新。');
  }
  const spec = `${read.pkg}@${askedLatest}`;
  const run = deps.selfUpdate ?? supply.modules.startSelfUpdate;
  let failure = '';
  const dshVersion = deps.dshVersion?.();
  const started = run(
    {
      dshHome: home,
      profile,
      pkg: read.pkg,
      from: read.version,
      to: askedLatest,
      ...(deps.running === undefined ? {} : { running: deps.running }),
      ...(dshVersion === undefined || dshVersion === '' ? {} : { dshVersion }),
      registry,
      pinned: true,
      packages,
    },
    (message: string) => {
      failure = message;
      deps.logger?.warn?.(`[dsh-workbench] ${message}`);
    },
  );
  if (!started.started) {
    throw new Error(failure === '' ? '工作台更新没有开始；稍后重试。' : failure);
  }
  deps.logger?.info?.(
    `[dsh-workbench] 自更新交给外部执行器（${started.paths.planFile}）：${read.version} → ${askedLatest}，本次操作不删除自己那一行`,
  );
  return {
    change: {
      application: 'restart-required',
      stage: 'install',
      changed: false,
      target: spec,
      bundle: read.pkg,
    },
    module: deps.installed?.(read.pkg) ?? { kind: 'unknown', pkg: read.pkg },
    supply: { state: 'no-needs' },
  };
}

const MIGRATION_TIMEOUT_MS = 120_000;

export interface WorkbenchFollowUpDeps {
  readonly dshHome: (() => string) | undefined;
  readonly profileName: (() => string | null) | undefined;
  readonly workbench: ((pkg: string) => ProfilePackage | undefined) | undefined;
  readonly seam?: Seam | undefined;
  readonly runMigration?: ((input: MigrationRunInput) => Promise<MigrationRunResult>) | undefined;
}

export interface WorkbenchFollowUpActions {
  migrateWorkbench(): Promise<{ readonly added: number; readonly files: number }>;
  dismissFollowUp(id: string): Promise<void>;
}

export function createWorkbenchFollowUps(deps: WorkbenchFollowUpDeps): WorkbenchFollowUpActions {
  const runMigration =
    deps.runMigration ??
    (async (input: MigrationRunInput): Promise<MigrationRunResult> => {
      const seam = deps.seam;
      if (seam === undefined) throw new Error('本机没有 shell 服务，无法执行迁移。');
      const outcome = await seam.run({
        argv: [runtimeNodePath(), input.script, '--migrate', '--force'],
        intent: { kind: 'host' },
        env: { ELECTRON_RUN_AS_NODE: '1', ...input.env },
        timeoutMs: MIGRATION_TIMEOUT_MS,
      });
      return { exitCode: outcome.exitCode ?? 1, stdout: outcome.stdout, stderr: outcome.stderr };
    });

  function homeAndProfile(): { readonly home: string; readonly profile: string } {
    if (deps.dshHome === undefined || deps.profileName === undefined) {
      throw new Error('读不到 DSH_HOME 或工作台配置名称，无法执行这一步。');
    }
    const home = deps.dshHome();
    const profile = deps.profileName();
    if (profile === null || profile === '') throw new Error('读不到工作台配置名称，无法执行这一步。');
    return { home, profile };
  }

  return {
    async migrateWorkbench() {
      const { home, profile } = homeAndProfile();
      const read = deps.workbench?.(PLUGIN_ID);
      if (read === undefined) throw new Error(`读不到这份工作台配置中安装的 ${PLUGIN_ID}，无法迁移。`);
      return migrateWorkbench({ home, profile, pkg: read.pkg, run: runMigration });
    },

    async dismissFollowUp(id) {
      const { home, profile } = homeAndProfile();
      dismissFollowUp(process.env.DSH_WORKBENCH_HOME ?? join(home, profile), id);
    },
  };
}
