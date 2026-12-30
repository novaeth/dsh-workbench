import { basename, dirname } from 'node:path';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext, UnitTitle } from '@dsh-workbench/shared/host-internal/base';
import type { DiagRecorder } from '@dsh-workbench/shared/host-internal/runtime';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import { declarationProblemsOf, PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import {
  corePeerBlockOf,
  corePeerOfManifest,
  corePeerVerdictOf,
  dshInstallAnchorOf,
  dshVersionIn,
  isValidVersion,
  visibleLatestVersionOf,
  visibleVersionsOf,
} from '@dsh-workbench/shared/host-internal/runtime';
import { UNIT_HEALTH_SERVICE } from '@/kernel/host/unit-health';
import { portOf } from '@/kernel/host/host-ports';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import type {
  ModuleVersion,
  UnreadableModule,
  WorkbenchSelfUpdate,
  WorkbenchVersion,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketReadsFace, ReadProgressReport, TrackedRead } from '../market/market-journal.js';
import { checkProgressOf, checkTrackSpecOf } from '../market/market-check-progress.js';
import { effectiveRegistryOf, managerResolvedRegistryOf } from '../market/effective-registry.js';
import { probeableModuleOf } from '../module/module-version-progress.js';
import { workbenchVersion } from './bundle-workbench-version.js';
import { migrationFollowUp } from '../migrate/migration-follow-up.js';
import { noteUnreadableModules } from '../module/module-unreadable-note.js';
import { dependencyReader } from '../workbench/profile-dependencies.js';
import { dshBlockOf, updateBlockOf } from './bundle-version-blocks.js';

export type ModuleVersionScope = 'all' | 'workbench';

export interface ModuleVersionFactsOptions {
  readonly force: boolean;
  readonly check: boolean;
  readonly scope: ModuleVersionScope;
}

export interface ModuleVersionFactsInput {
  readonly ctx: DshHostContext;
  readonly seam: Seam | undefined;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
  readonly running?: string | undefined;
  readonly selfUpdate?: (() => WorkbenchSelfUpdate | undefined) | undefined;
  readonly diag?: DiagRecorder | undefined;
  readonly journal?: MarketReadsFace | undefined;
  readonly options: ModuleVersionFactsOptions;
}

export interface ModuleVersionsFacts {
  readonly modules: readonly ModuleVersion[];
  readonly unreadable?: readonly UnreadableModule[];
  readonly workbench?: WorkbenchVersion;
  readonly selfUpdate?: WorkbenchSelfUpdate;
}

const refusalLog = new Map<string, string>();

export function resetRefusalLog(): void {
  refusalLog.clear();
}

function titleOf(raw: unknown): UnitTitle | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const title = (raw as Readonly<Record<string, unknown>>).title;
  if (typeof title !== 'object' || title === null || Array.isArray(title)) return undefined;
  const record = title as Readonly<Record<string, unknown>>;
  const zh = typeof record.zh === 'string' ? record.zh.trim() : '';
  const en = typeof record.en === 'string' ? record.en.trim() : '';
  if (zh === '' || en === '') return undefined;
  return { zh, en };
}

export async function moduleVersionFactsOf(input: ModuleVersionFactsInput): Promise<ModuleVersionsFacts> {
  const { ctx, seam, diag, journal, running, options } = input;
  const supply: SupplyPort = adaptersOf(ctx).supply;
  const channelsNow = input.readPrereleaseChannels();
  const manager = supply.modules.readBundleManager(ctx);
  const dir = supply.modules.profileDirOf(ctx);
  const installAnchor = dshInstallAnchorOf(ctx);
  const dshVersion = dshVersionIn(installAnchor);
  const roster = supply.modules.installedRoster(dir);
  const unreadable = roster.unreadable();
  noteUnreadableModules(diag, unreadable);
  if (manager === undefined) {
    const empty: ModuleVersionsFacts = {
      modules: [],
      ...(unreadable.length === 0 ? {} : { unreadable }),
    };
    return empty;
  }
  const found = roster.modules();
  const health = portOf(ctx, UNIT_HEALTH_SERVICE);
  const refusals = new Map<string, readonly string[]>(
    (health?.refusals() ?? [])
      .filter((one) => one.unit !== '')
      .map((one) => [one.unit, one.reasons]),
  );
  const force = options.force;
  const check = options.check;
  const workbenchOnly = options.scope === 'workbench';
  const fallback = await managerResolvedRegistryOf(manager);
  const dependencyOf = dependencyReader(dir);
  const probeableTotal = found.filter((module) => probeableModuleOf(module, seam, fallback)).length;
  let probeDone = 0;
  const run = async (report: ReadProgressReport): Promise<TrackedRead<ModuleVersionsFacts>> => {
    const advance = (): void => {
      probeDone += 1;
      report(checkProgressOf('modules', probeDone, probeableTotal));
    };
    const modulesTask: Promise<ModuleVersion[]> = workbenchOnly
      ? Promise.resolve([])
      : Promise.all(
          found.map(async (module): Promise<ModuleVersion> => {
            const local = module.local === true;
            const fromRegistry = module.fromRegistry !== false;
            const registry = fromRegistry
              ? await effectiveRegistryOf({
                  pkg: module.pkg,
                  profileDir: dir,
                  installed: module,
                  managerDefault: async () => fallback,
                })
              : undefined;
            const spec = dependencyOf(module.pkg);
            const probeable = check && probeableModuleOf(module, seam, fallback);
            const probed =
              !probeable || seam === undefined || registry === undefined
                ? undefined
                : await supply.env.latestVersion({
                    seam,
                    name: module.pkg,
                    registry,
                    force,
                    prereleaseChannels: channelsNow,
                  });
            if (probeable) advance();
            const list =
              !local &&
              fromRegistry &&
              check &&
              seam !== undefined &&
              registry !== undefined &&
              probed !== undefined &&
              supply.modules.isNewerVersion(probed, module.version) &&
              manager.listVersions !== undefined
                ? await manager.listVersions(module.pkg, registry).catch(() => null)
                : null;
            const listed = list?.status === 'listed' ? list.versions : [];
            const visible = visibleVersionsOf(listed, channelsNow);
            const newest = visibleLatestVersionOf(listed.map((entry) => entry.version), channelsNow);
            const candidate =
              newest === undefined
                ? probed
                : probed === undefined || supply.modules.isNewerVersion(newest, probed)
                  ? newest
                  : probed;
            const latest =
              candidate !== undefined && !supply.modules.isNewerVersion(module.version, candidate) ? candidate : undefined;
            const raw = roster.packageOf(module.pkg).declaration;
            const declared = raw === undefined ? [] : declarationProblemsOf(module.pkg, raw);
            const title = titleOf(raw);
            const refused = refusals.get(module.unit) ?? (declared.length === 0 ? undefined : declared);
            const latestPair =
              latest === undefined || latest === module.version || seam === undefined || registry === undefined
                ? undefined
                : await Promise.all([
                    supply.modules.registryDeclarationOf({ seam, name: module.pkg, registry, force }),
                    supply.env.versionManifestOf({ seam, name: module.pkg, version: latest, registry, force }),
                  ]);
            const latestRaw = latestPair?.[0];
            const latestManifest = latestPair?.[1];
            const peerBlocked =
              latestRaw === undefined
                ? undefined
                : updateBlockOf(latestRaw, declarationProblemsOf(module.pkg, latestRaw));
            const coreBlocked = corePeerBlockOf(corePeerOfManifest(latestManifest), running);
            const incompatible = visible.find((entry) => entry.version === latest)?.incompatible;
            const installedIncompatible = roster.incompatibleOf(module.pkg, dshVersion);
            const latestBlocked = coreBlocked ?? peerBlocked ?? dshBlockOf(incompatible);
            const installedPeer = roster.packageOf(module.pkg).corePeer;
            const installedBlocked =
              corePeerVerdictOf(installedPeer, running) === 'unsatisfied' &&
              installedPeer !== undefined &&
              running !== undefined
                ? {
                    kind: 'needs-workbench' as const,
                    requirements: { [PLUGIN_ID]: installedPeer },
                    runtimeVersion: running,
                  }
                : undefined;
            if (refused === undefined) {
              refusalLog.delete(module.pkg);
            } else {
              const line = refused.join('；');
              if (refusalLog.get(module.pkg) !== line) {
                refusalLog.set(module.pkg, line);
                ctx.logger?.warn?.(`[dsh-workbench] ${module.pkg} 已安装但不可用：${line}`);
              }
            }
            return {
              unit: module.unit,
              pkg: module.pkg,
              installed: module.version,
              registryManaged: fromRegistry && !local,
              ...(title === undefined ? {} : { title }),
              ...(latest === undefined ? {} : { latest }),
              ...(latestBlocked === undefined && installedBlocked === undefined
                ? {}
                : {
                    ...(latestBlocked === undefined ? {} : { latestBlocked }),
                    ...(installedBlocked === undefined ? {} : { installedBlocked }),
                  }),
              ...(local
                ? { local: true, latestUnavailable: 'local' as const }
                : latest !== undefined
                  ? {}
                  : !fromRegistry
                    ? { latestUnavailable: 'not-registry' as const }
                    : registry === undefined
                      ? { latestUnavailable: 'no-registry' as const }
                      : check
                        ? { latestUnavailable: 'probe-failed' as const }
                        : {}),
              ...(refused === undefined ? {} : { refused }),
              ...(installedIncompatible === undefined
                ? {}
                : { incompatible: { kind: 'incompatible' as const, ...installedIncompatible } }),
              ...(list === null ? {} : { versions: list }),
              ...(spec === undefined ? {} : { spec }),
              ...(spec !== undefined && isValidVersion(spec) ? { declared: spec.trim() } : {}),
              ...(registry === undefined ? {} : { registry }),
            };
          }),
        );
    const selfUpdateNow = input.selfUpdate?.();
    const profile = dir === null ? '' : basename(dir);
    const home = dir === null ? undefined : dirname(dirname(dir));
    const followUp =
      profile === '' || home === undefined
        ? undefined
        : migrationFollowUp({
            home,
            profile,
            ...(process.env.DSH_WORKBENCH_HOME === undefined || process.env.DSH_WORKBENCH_HOME === ''
              ? {}
              : { runtimeRoot: process.env.DSH_WORKBENCH_HOME }),
          });
    const workbenchTask = workbenchVersion(supply, {
      dir,
      ...(installAnchor === null ? {} : { installAnchor }),
      seam,
      fallback,
      force,
      check,
      prereleaseChannels: channelsNow,
      manager,
      ...(running === undefined ? {} : { running }),
      ...(followUp === undefined ? {} : { followUp }),
      logger: ctx.logger,
    });
    const [modules, workbench] = await Promise.all([modulesTask, workbenchTask]);
    const facts: ModuleVersionsFacts = {
      modules,
      ...(unreadable.length === 0 ? {} : { unreadable }),
      ...(workbench === undefined ? {} : { workbench }),
      ...(selfUpdateNow === undefined ? {} : { selfUpdate: selfUpdateNow }),
    };
    return { outcome: 'unchecked', value: facts };
  };
  if (check && !workbenchOnly && journal !== undefined) {
    return await journal.track(checkTrackSpecOf('modules', probeableTotal), run);
  }
  return (await run(() => undefined)).value;
}
