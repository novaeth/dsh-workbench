import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { basename, join } from 'node:path';
import type { BundleManager, InstalledModule, ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import {
  hasModuleRow,
  isShippedApplication,
  profileBundlesOf,
} from '@dsh-workbench/shared/host-internal/profile';
import {
  corePeerOfManifest,
  corePeerVerdictOf,
  pollUntil,
  runningVersionOf,
} from '@dsh-workbench/shared/host-internal/runtime';
import { readSelfUpdateMarkerFile, storeMismatchIn } from '@dsh-workbench/shared/host-internal/supply';
import type { Need } from '@dsh-workbench/shared';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { approveBuildsOrProblem } from './market-pending-builds';
import { replaceRouted, type MarketRoutePorts } from '../market-routes/market-route';
import type { MarketWriteRuntime } from './market-runtime';
import { verifyBundleUpdate } from './market-verify';
import { UNPROBED_VERSION_PROBLEM, resolveWorkbenchReleasePackages } from './market-workbench-update';
import type { ActionProgressReport, BundleInstallOutcome } from './market-types';

export interface BundleUpdateInput {
  readonly manager: BundleManager;
  readonly routePorts: MarketRoutePorts;
  readonly sweep: () => Promise<void>;
  readonly refreshSupply: (unit: string, declared?: readonly Need[] | undefined) => Promise<void>;
  readonly declaredOnDisk?: ((pkg: string) => readonly Need[] | undefined) | undefined;
  readonly approvedBuilds?: readonly string[] | undefined;
  readonly report?: ActionProgressReport | undefined;
  readonly swapWaitMs?: number | undefined;
  readonly swapPollMs?: number | undefined;
  readonly runningVersion?: string | undefined;
  readonly profile?: string | undefined;
}

function updateCallOf(runtime: MarketWriteRuntime, input: BundleUpdateInput) {
  const { profileSupply, approvalBuild, logging } = runtime;
  const {
    supply,
    modules,
    installed,
    seam,
    profileDir,
    profileName,
    dshHome,
    readPrereleaseChannels,
  } = profileSupply;
  const profile =
    input.profile ??
    profileName?.() ??
    (profileDir === undefined || profileDir === null ? undefined : basename(profileDir));
  return {
    supply,
    modules,
    installed,
    seam,
    manager: input.manager,
    routeDeps: input.routePorts,
    sweep: input.sweep,
    refreshSupply: input.refreshSupply,
    declaredOnDisk: input.declaredOnDisk,
    logger: logging.logger,
    profile,
    profileDir,
    dshHome: dshHome?.(),
    profileName: profile,
    readPrereleaseChannels,
    approvedBuilds: input.approvedBuilds,
    buildApproval: approvalBuild.buildApproval,
    report: input.report,
    swapWaitMs: input.swapWaitMs,
    swapPollMs: input.swapPollMs,
    runningVersion: input.runningVersion,
  };
}

type UpdateCall = ReturnType<typeof updateCallOf>;

function stillStuck(change: BundleChange, after: InstalledModule, before: string | undefined): boolean {
  if (!isShippedApplication(change.application)) return true;
  return before !== undefined && after.kind === 'module' && after.version === before;
}

function remedyOf(
  deps: UpdateCall,
  change: BundleChange,
  before: string | undefined,
  afterVersion: string | undefined,
  spec: string,
): { readonly command: string } | undefined {
  const name = deps.profileName ?? deps.profile;
  if (name === undefined) return undefined;
  const stuck = !isShippedApplication(change.application);
  const unchanged = before !== undefined && afterVersion === before;
  if (!stuck && !unchanged) return undefined;
  const add = `dsh plugin --profile ${name} add ${quoteShellArg(spec)}`;
  if (!storeMismatchIn(`${change.errorCode ?? ''} ${change.errorDetail ?? ''}`)) {
    return { command: add };
  }
  const dir = deps.profileDir;
  if (dir === undefined || dir === null) return { command: add };
  return { command: `rm -rf ${quoteShellArg(join(dir, 'node_modules'))} && ${add}` };
}

async function restoreRemovedBundle(
  pkg: string,
  before: string | undefined,
  registry: string | undefined,
  deps: UpdateCall,
): Promise<string | undefined> {
  if (before === undefined) return undefined;
  try {
    const change = await deps.manager.install({
      spec: `${pkg}@${before}`,
      ...(registry === undefined ? {} : { registry }),
    });
    const back = deps.installed?.(pkg) ?? { kind: 'unknown', pkg };
    if (change !== null && back.kind === 'module' && back.version === before) {
      deps.logger?.warn?.(`[dsh-workbench] ${pkg} 更新后读不到它了 —— 已把 ${before} 装回去`);
      return before;
    }
    deps.logger?.warn?.(`[dsh-workbench] ${pkg} 更新后读不到它了，装回 ${before} 也没成`);
  } catch (error) {
    deps.logger?.warn?.(
      `[dsh-workbench] ${pkg} 更新后读不到它了，装回 ${before} 失败：${
        messageOf(error)
      }`,
    );
  }
  return undefined;
}

function bundleDropped(deps: UpdateCall, pkg: string): boolean {
  const dir = deps.profileDir;
  if (dir === undefined || dir === null) return false;
  try {
    return !profileBundlesOf(dir).includes(pkg);
  } catch {
    return false;
  }
}

async function reEnableBundle(pkg: string, deps: UpdateCall): Promise<boolean> {
  if (!bundleDropped(deps, pkg)) return false;
  if (deps.manager.setEnabled === undefined) return false;
  const change = await deps.manager.setEnabled(pkg, true).catch(() => null);
  const back = !bundleDropped(deps, pkg);
  deps.logger?.warn?.(
    back
      ? `[dsh-workbench] ${pkg} 更新后从 profile 名单里掉了 —— 已把它那一行放回去，重启后生效`
      : `[dsh-workbench] ${pkg} 更新后从工作台配置的名单中移除；恢复失败（${change?.errorCode ?? '原因未识别'}）`,
  );
  return back;
}

export async function updateModuleBundle(
  unit: string,
  runtime: MarketWriteRuntime,
  input: BundleUpdateInput,
): Promise<BundleInstallOutcome | null> {
  const deps = updateCallOf(runtime, input);
  const supply = deps.supply;
  const approval = deps.buildApproval;
  const problem = approveBuildsOrProblem(deps.approvedBuilds, approval);
  if (problem !== undefined) throw new Error(problem);
  const found = (deps.modules?.() ?? []).find((item) => item.unit === unit);
  if (found === undefined) return null;
  if (found.local === true) {
    throw new Error(`这份模块装的是本地那一份（${found.pkg}），不从源上更新 —— 要更新先把它换成源上的版本。`);
  }
  const pkg = found.pkg;
  const before = found.version;
  const read = deps.installed?.(pkg) ?? { kind: 'unknown', pkg };
  const registry = read.kind === 'module' ? read.registry : undefined;
  const latest =
    deps.seam === undefined || registry === undefined
      ? undefined
      : await supply.env.latestVersion({
          seam: deps.seam,
          name: pkg,
          registry,
          force: true,
          prereleaseChannels: deps.readPrereleaseChannels(),
        });
  if (latest !== undefined && supply.modules.isNewerVersion(before, latest)) return null;
  const running = deps.runningVersion ?? runningVersionOf(import.meta.url);
  if (latest !== undefined && deps.seam !== undefined && registry !== undefined) {
    const manifest = await supply.env.versionManifestOf({
      seam: deps.seam,
      name: pkg,
      version: latest,
      registry,
      force: true,
    });
    const peer = corePeerOfManifest(manifest);
    if (peer !== undefined && corePeerVerdictOf(peer, running) === 'unsatisfied') {
      throw new Error(
        `源上的新版要求工作台 ${peer}，当前 ${running ?? '未知'} —— 先升级工作台，再更新这个模块。`,
      );
    }
    const declared = await supply.modules.registryDeclarationOf({
      seam: deps.seam,
      name: pkg,
      registry,
      force: true,
    });
    if (declared !== undefined && supply.modules.declarationRefusalOf(pkg, declared).length > 0) {
      throw new Error('源上的新版和当前工作台的版本不匹配 —— 先升级工作台，再更新这个模块。');
    }
  }
  const spec = latest === undefined ? pkg : `${pkg}@${latest}`;
  const rowModule =
    deps.profileDir !== undefined && deps.profileDir !== null && hasModuleRow(deps.profileDir, pkg);
  const target =
    deps.seam === undefined || registry === undefined
      ? undefined
      : await supply.modules.packageRouteOf({ spec, seam: deps.seam, registry });
  const delegated =
    !rowModule &&
    target?.kind !== 'dsh-module' &&
    latest !== undefined &&
    registry !== undefined &&
    found.fromRegistry !== false &&
    deps.manager.updateBundle !== undefined
      ? await deps.manager.updateBundle(pkg, latest, { registry }).catch(() => null)
      : null;
  const forwarded = delegated !== null && delegated.change.errorCode !== 'invalid-spec' ? delegated : null;
  const base: BundleInstallOutcome =
    forwarded === null
      ? await replaceRouted(deps.routeDeps, spec, {
          ...(registry === undefined ? {} : { registry }),
          ...(deps.approvedBuilds === undefined ? {} : { approvedBuilds: deps.approvedBuilds }),
          ...(deps.report === undefined ? {} : { report: deps.report }),
        })
      : {
          change: forwarded.change,
          module: deps.installed?.(pkg) ?? { kind: 'unknown', pkg },
          supply: { state: 'no-needs' },
          ...(forwarded.restore?.version === undefined ? {} : { restored: forwarded.restore.version }),
        };
  await deps.sweep();
  const readAfter = deps.installed?.(pkg) ?? { kind: 'unknown', pkg };
  const restored =
    readAfter.kind === 'module'
      ? base.restored
      : (base.restored ?? (await restoreRemovedBundle(pkg, before, registry, deps)));
  if (readAfter.kind === 'module' && forwarded !== null) await reEnableBundle(pkg, deps);
  let after = deps.installed?.(pkg) ?? { kind: 'unknown', pkg };
  const verified = verifyBundleUpdate({
    change: base.change,
    before,
    after,
    ...(restored === undefined ? {} : { restored }),
  });
  let change = verified.change;
  let restoredVersion = verified.restored;
  const precheckRefused = forwarded !== null && forwarded.step === 'check';
  const swapWanted =
    !precheckRefused &&
    pkg === PLUGIN_ID &&
    stillStuck(change, after, before) &&
    before !== undefined &&
    deps.dshHome !== undefined &&
    deps.profileName !== undefined;
  let swap: InstalledModule | undefined;
  if (swapWanted) {
    const swapHome = deps.dshHome;
    const swapProfile = deps.profileName;
    if (swapHome === undefined || swapProfile === undefined || deps.seam === undefined || registry === undefined || latest === undefined) {
      throw new Error(UNPROBED_VERSION_PROBLEM);
    }
    const packages = await resolveWorkbenchReleasePackages(supply.env, {
      pkg,
      seam: deps.seam,
      registry,
      version: latest,
    });
    swap = await swapExternally(
      Object.assign(
        { supply: supply.modules, installed: deps.installed, dshHome: swapHome, profile: swapProfile },
        deps.logger === undefined ? {} : { logger: deps.logger },
        deps.swapWaitMs === undefined ? {} : { waitMs: deps.swapWaitMs },
        deps.swapPollMs === undefined ? {} : { pollMs: deps.swapPollMs },
      ),
      {
        pkg,
        from: before,
        to: latest,
        pinned: true,
        registry,
        packages,
      },
    );
  }
  if (swap !== undefined) {
    const swapVersion = swap.kind === 'module' ? swap.version : '';
    after = swap;
    restoredVersion = undefined;
    change = {
      application: 'restart-required',
      stage: 'install',
      changed: true,
      target: pkg,
      bundle: pkg,
      ...(swapVersion === '' ? {} : { version: swapVersion }),
    };
  }
  const declared = after.kind === 'module' ? deps.declaredOnDisk?.(after.pkg) : undefined;
  const supplyState =
    forwarded === null || after.kind !== 'module'
      ? base.supply
      : await deps.routeDeps.supplyAfter(
          after,
          change,
          deps.approvedBuilds === undefined ? undefined : { approvedBuilds: deps.approvedBuilds },
        );
  let depRefresh: { state: 'failed'; reason: string } | undefined;
  try {
    await deps.refreshSupply(unit, declared);
  } catch (error) {
    const reason = messageOf(error);
    depRefresh = { state: 'failed', reason };
    deps.logger?.warn?.(`[dsh-workbench] 依赖刷新失败：${reason}`);
  }
  const remedy = stillStuck(change, after, before)
    ? remedyOf(deps, change, before, after.kind === 'module' ? after.version : undefined, spec)
    : undefined;
  return {
    ...base,
    change,
    module: after,
    supply: supplyState,
    ...(restoredVersion === undefined ? {} : { restored: restoredVersion }),
    ...(depRefresh === undefined ? {} : { depRefresh }),
    ...(remedy === undefined ? {} : { remedy }),
  };
}

export interface ExternalSwapDeps {
  readonly supply: Pick<ModulePort, 'startSelfUpdate'>;
  readonly installed: ((pkg: string) => InstalledModule) | undefined;
  readonly dshHome: string;
  readonly profile: string;
  readonly pollMs?: number | undefined;
  readonly waitMs?: number | undefined;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
}

export interface ExternalSwapInput {
  readonly pkg: string;
  readonly from: string;
  readonly to: string;
  readonly pinned: boolean;
  readonly registry?: string | undefined;
  readonly packages?: readonly string[] | undefined;
}

const DEFAULT_POLL_MS = 400;
const DEFAULT_WAIT_MS = 60_000;

function landedIn(after: InstalledModule, input: ExternalSwapInput): boolean {
  if (after.kind !== 'module') return false;
  return input.to === '' ? after.version !== input.from : after.version === input.to;
}

export async function swapExternally(
  deps: ExternalSwapDeps,
  input: ExternalSwapInput,
): Promise<InstalledModule | undefined> {
  let marker: string;
  try {
    marker = deps.supply.startSelfUpdate(
      {
        dshHome: deps.dshHome,
        profile: deps.profile,
        pkg: input.pkg,
        from: input.from,
        to: input.to,
        ...(input.registry === undefined ? {} : { registry: input.registry }),
        ...(input.packages === undefined ? {} : { packages: input.packages }),
        pinned: input.pinned,
      },
      (message) => deps.logger?.warn?.(`[dsh-workbench] ${message}`),
    ).paths.marker;
  } catch (error) {
    deps.logger?.warn?.(
      `[dsh-workbench] 外部版本切换启动失败（${input.pkg}）：${messageOf(error)}`,
    );
    return undefined;
  }
  let state = 'timeout';
  await pollUntil(
    () => {
      const read = readSelfUpdateMarkerFile(marker) ?? {};
      if (read.pkg !== input.pkg || read.state === undefined || read.state === 'running') return false;
      state = read.state;
      return true;
    },
    { waitMs: deps.waitMs ?? DEFAULT_WAIT_MS, pollMs: deps.pollMs ?? DEFAULT_POLL_MS },
  );
  const after = deps.installed?.(input.pkg) ?? { kind: 'unknown', pkg: input.pkg };
  const version = after.kind === 'module' ? after.version : '读不到';
  deps.logger?.info?.(`[dsh-workbench] 外部换版 ${input.pkg}：${state}，已安装 ${version}`);
  return landedIn(after, input) ? after : undefined;
}
