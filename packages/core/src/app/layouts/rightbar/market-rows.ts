export {
  installedRows,
  installedIdSet,
  latestCheckSummary,
  refusalReasons,
  refusalRows,
  withClientRefusals,
} from './market-installed-rows';
export type { InstalledWorkbenchModule, LatestCheckSummary } from './market-installed-rows';

import type { ModuleVersion } from '@/kernel/contract/bundle-install';
import { hostLabel } from '../host-requirement';
import { marketBlockedOf, marketStatus } from '@dsh-workbench/shared';
import { dotOfLevel, dotOfState, dotTable, levelOfState, noticeKeyOf, type MarketDot } from './market-level';
import type { NeedState, SupplySource, Translate, UnitManifest } from '@dsh-workbench/shared';
import { depOnlyOutdated, supplyNeedsOf } from '@dsh-workbench/shared';
import { isOnMachine } from './market-state';
import type {
  MarketHint,
  MarketNote,
  MarketRow,
  MarketRowAction,
  MarketState,
  ModuleUpdate,
} from './market-row-types';
import { updateBlockHintOf } from './market-update-block';
import type { SharedRow } from './market-shared-rows';
import { workbenchActionsOf } from './market-workbench-row';

import type { CapabilityMap } from '@/shared/hooks/use-capabilities';

export type {
  MarketHint,
  MarketHintKey,
  MarketNote,
  MarketRow,
  MarketRowAction,
  MarketState,
  ModuleUpdate,
} from './market-row-types';
export type { SharedRow, SharedState } from './market-shared-rows';
export { SHARED_DOT, SHARED_STATE_KEY, sharedActions, sharedRows } from './market-shared-rows';
export type { MarketDot };

const MARKET_STATE_TABLE: Readonly<Record<MarketState, { readonly key: string }>> = {
  checking: { key: 'panels.market.checking' },
  installed: { key: 'panels.market.installed' },
  inactive: { key: 'panels.market.notActive' },
  unusable: { key: 'panels.market.notUsable' },
  broken: { key: 'panels.market.broken' },
  unsupported: { key: 'panels.market.notUsable' },
  outdated: { key: 'panels.market.moduleOutdated' },
  'needs-update': { key: 'panels.market.needsUpdate' },
  'older-on-disk': { key: 'panels.market.olderOnDisk' },
  'pending-restart': { key: 'panels.market.pendingRestart' },
  'pending-followup': { key: 'panels.market.pendingFollowUp' },
  missing: { key: 'panels.market.missing' },
  unchecked: { key: 'panels.market.unchecked' },
  unknown: { key: 'panels.market.unchecked' },
};

function columnOf<K extends string, T, R>(
  table: Readonly<Record<K, T>>,
  pick: (value: T) => R,
): Readonly<Record<K, R>> {
  const out: Partial<Record<K, R>> = {};
  for (const key of Object.keys(table) as K[]) out[key] = pick(table[key] as T);
  return out as Readonly<Record<K, R>>;
}

export const MARKET_STATE_KEY = columnOf(MARKET_STATE_TABLE, (value) => value.key);

export const MARKET_DOT: Readonly<Record<MarketState, MarketDot>> = dotTable(
  Object.keys(MARKET_STATE_TABLE) as MarketState[],
  dotOfState,
);

export type ModuleUpdateMap = Readonly<Record<string, ModuleUpdate>>;

export function marketRowTitle(row: MarketRow, t: Translate): string {
  return row.label ?? t(row.titleKey);
}

const SWITCH_LOCKED: ReadonlySet<MarketState> = new Set(['unusable', 'broken']);

export function marketDotOf(row: MarketRow): MarketDot {
  if (row.level !== undefined && row.state !== 'checking') return dotOfLevel(row.level);
  if (row.state === 'missing' && row.version?.installed !== undefined) return 'error';
  return dotOfState(row.state);
}

export function marketSwitchLocked(row: MarketRow): boolean {
  if (SWITCH_LOCKED.has(row.state)) return true;
  return row.state === 'missing' && row.version?.installed !== undefined;
}

export function marketActions(row: MarketRow): MarketRowAction[] {
  if (row.workbench === true) return workbenchActionsOf(row);
  const handoffOnly = row.askAgent === true && row.stateKey === 'panels.market.notLoaded';
  if (row.plugin === true) {
    return [
      ...(row.canUpdate ? (['update-plugin'] as const) : []),
      ...(row.canUninstall ? (['uninstall-plugin'] as const) : []),
    ];
  }
  return [
    ...(row.canInstall || row.installDeps === true ? (['install'] as const) : []),
    ...(row.reinstall !== undefined
      ? (['install-version'] as const)
      : row.moduleUpdate === undefined
        ? row.askAgent === true
          ? (['ask-agent'] as const)
          : row.canUpdate
            ? [row.updateDependency === true ? ('update-dependency' as const) : ('update' as const)]
            : []
        : row.moduleUpdate.blocked === undefined
          ? ([
              row.market === undefined || row.pkg === undefined
                ? ('update-bundle' as const)
                : ('install-version' as const),
            ])
          : []),
    ...(row.canUninstall && !handoffOnly
      ? ([row.removeViaBundle === true ? 'remove-bundle' : 'uninstall'] as const)
      : []),
  ];
}

export function updatablePlugins(rows: readonly MarketRow[]): readonly MarketRow[] {
  const updatable = rows.filter((row) => row.canUpdate === true);
  return updatable.length > 1 ? updatable : [];
}

function stateOf(
  capability: CapabilityMap[string] | undefined,
  manifest: UnitManifest,
  installed: boolean,
): MarketState {
  if (capability === undefined) {
    return installed && supplyNeedsOf(manifest).length === 0 ? 'installed' : 'unknown';
  }
  if (capability.released === true) return 'missing';
  if (capability.status === 'missing') return 'missing';
  if (capability.status === 'outdated') return depOnlyOutdated(capability) ? 'outdated' : 'needs-update';
  if (capability.status === 'unchecked') return 'unchecked';
  if (capability.status === 'unsupported') return 'unsupported';
  if (capability.status === 'failed') return 'broken';
  return 'installed';
}

function isOutdated(capability: CapabilityMap[string] | undefined): boolean {
  if (capability?.status === 'outdated') return true;
  return capability?.needs.some((need) => need.status === 'outdated' || need.status === 'unsatisfied') === true;
}

export function capabilityOutdated(capabilities: CapabilityMap | null, unit: string): boolean {
  return isOutdated(capabilities?.[unit]);
}

function envNameOf(source: SupplySource | undefined): string {
  if (source === undefined) return '';
  if (source.kind === 'local') return source.env ?? '';
  if (source.kind === 'npm') return source.registryEnv ?? '';
  return '';
}

function noteOf(
  state: MarketState,
  capability: CapabilityMap[string] | undefined,
  manifest: UnitManifest,
): MarketNote | undefined {
  if (
    state === 'installed' ||
    state === 'inactive' ||
    state === 'pending-restart' ||
    state === 'older-on-disk'
  ) {
    return undefined;
  }
  if (state === 'unsupported') return { key: 'panels.market.moduleRefused', params: {} };
  const problem: NeedState | undefined = capability?.needs.find((need) => need.status !== 'ok');
  if (problem === undefined) return undefined;
  if (problem.kind === 'env') return { key: 'panels.market.needEnv', params: { env: problem.name } };
  if (problem.kind === 'bin') return { key: 'panels.market.needBinary', params: { command: problem.name } };
  if (problem.kind === 'lib') return { key: 'panels.market.needLib', params: { name: problem.name } };
  const declared = manifest.needs?.find(
    (item) => item.kind === problem.kind && item.name === problem.name,
  );
  const builtin =
    declared !== undefined &&
    (declared.kind === 'extension' || declared.kind === 'lib') &&
    (declared.sources ?? []).some((source) => source.kind === 'builtin');
  if (builtin && problem.status === 'missing') {
    return { key: 'panels.market.needBuiltinMissing', params: {} };
  }
  if (problem.provision === 'env-missing') {
    const need = manifest.needs?.find((item) => item.kind === 'extension' && item.name === problem.name);
    const source = need?.kind === 'extension' ? need.sources?.find((item) => envNameOf(item) !== '') : undefined;
    return { key: 'panels.market.needEnv', params: { env: envNameOf(source) } };
  }
  if (problem.provision === 'not-declared') {
    return { key: 'panels.market.noSourceNeed', params: { need: problem.name } };
  }
  if (problem.provision === 'malformed') return { key: 'panels.market.badSource', params: {} };
  return undefined;
}

export function marketCatalog(
  manifests: readonly UnitManifest[],
  installable: ReadonlySet<string> | null | undefined,
): readonly UnitManifest[] {
  if (installable === undefined || installable === null) {
    return manifests.filter((manifest) => supplyNeedsOf(manifest).length > 0);
  }
  return manifests.filter((manifest) => installable.has(manifest.id));
}

export function liveManifests(
  manifests: readonly UnitManifest[],
  capabilities: CapabilityMap | null,
  installed: ReadonlySet<string> | null,
): readonly UnitManifest[] {
  if (capabilities === null || installed === null) return manifests;
  const gone = new Set(
    marketRows(manifests, capabilities)
      .filter(
        (row) =>
          !installed.has(row.id) &&
          marketActions(row).length === 0 &&
          (row.state === 'unknown' || row.state === 'unchecked'),
      )
      .map((row) => row.id),
  );
  if (gone.size === 0) return manifests;
  return manifests.filter((manifest) => !gone.has(manifest.id));
}

export function marketHasUpdates(rows: readonly MarketRow[], shared: readonly SharedRow[] = []): boolean {
  return (
    rows.some((row) => {
      const newer =
        row.version?.latest !== undefined && row.version.latest !== row.version.installed;
      return newer || row.staleDeps !== undefined || row.state === 'outdated';
    }) ||
    shared.some((row) => row.state === 'outdated' || row.state === 'unsatisfied')
  );
}

export function marketUpdatesOf(
  modules: readonly ModuleVersion[] | null,
): ModuleUpdateMap {
  if (modules === null) return {};
  const next: Record<string, ModuleUpdate> = {};
  for (const module of modules) {
    const local = module.local === true;
    next[module.unit] = {
      installed: module.installed,
      ...(local || module.latest === undefined ? {} : { latest: module.latest }),
      ...(local || module.latest === undefined || module.latestBlocked === undefined
        ? {}
        : { blocked: module.latestBlocked }),
      ...(module.installedBlocked === undefined ? {} : { installedBlocked: module.installedBlocked }),
      ...(local ? { local: true } : {}),
      ...(module.declared === undefined ? {} : { declared: module.declared }),
      ...(local || module.market === undefined ? {} : { market: module.market }),
      pkg: module.pkg,
      ...(module.spec === undefined ? {} : { spec: module.spec }),
      ...(module.registry === undefined ? {} : { registry: module.registry }),
    };
  }
  return next;
}

export function checkingRows(
  rows: readonly MarketRow[],
  scope: { readonly units: ReadonlySet<string> },
): MarketRow[] {
  return rows.map((row) => {
    if (row.state !== 'unknown' && row.state !== 'unchecked') return row;
    if (!scope.units.has(row.id)) return row;
    return { ...row, state: 'checking', hint: undefined, note: undefined };
  });
}

export function marketRows(
  manifests: readonly UnitManifest[],
  capabilities: CapabilityMap | null,
  updates: ModuleUpdateMap = {},
  defaults: ReadonlySet<string> = new Set(),
  changed: Readonly<Record<string, number>> = {},
  held: ReadonlySet<string> = new Set(),
): MarketRow[] {
  const rows: MarketRow[] = [];
  for (const manifest of manifests) {
    const capability = capabilities?.[manifest.id];
    const install = capability?.needs.some((need) => need.provision === 'ready') === true;
    const installDeclared = capability?.needs.some((need) => need.provision !== undefined) === true;
    const undeclared = capability?.needs.find(
      (need) => need.provision === 'not-declared' && (need.kind === 'extension' || need.kind === 'lib'),
    );
    const entry = updates[manifest.id];
    const local = entry?.local === true;
    const state: MarketState =
      capabilities === null
        ? 'checking'
        : stateOf(capability, manifest, entry !== undefined);
    const onMachine = isOnMachine(state) || entry !== undefined;
    const reAdopt = capability?.released === true && !installDeclared;
    const drifted = entry?.declared !== undefined && entry.declared !== entry.installed;
    const driftPkg = entry?.pkg ?? entry?.market?.pkg;

    const moduleUpdate =
      entry === undefined || entry.latest === undefined || entry.latest === entry.installed
        ? undefined
        : {
            installed: entry.installed,
            latest: entry.latest,
            ...(entry.blocked === undefined ? {} : { blocked: entry.blocked }),
            ...(entry.market === undefined ? {} : { market: entry.market }),
            ...(entry.pkg === undefined ? {} : { pkg: entry.pkg }),
            ...(entry.spec === undefined ? {} : { spec: entry.spec }),
            ...(entry.registry === undefined ? {} : { registry: entry.registry }),
          };
    const staleAll = (capability?.needs ?? []).filter(
      (need) =>
        (need.kind === 'extension' || need.kind === 'lib') &&
        need.status === 'outdated' &&
        ((need.missing?.length ?? 0) === 0 || need.latest !== undefined),
    );
    const staleDeps = staleAll.map((need) => need.name).filter((name) => !held.has(name));
    const depsOnly =
      moduleUpdate === undefined && capability !== undefined && depOnlyOutdated(capability);
    const decisionCapability =
      capability ?? (capabilities === null || supplyNeedsOf(manifest).length > 0 ? null : undefined);
    const decision = marketStatus({
      unit: manifest.id,
      ...(decisionCapability === undefined ? {} : { capability: decisionCapability }),
      ...(capability?.released === true ? { released: true } : {}),
      ...(entry?.installed === undefined ? {} : { installed: entry.installed }),
      ...(entry?.latest === undefined ? {} : { latest: entry.latest }),
      ...(marketBlockedOf(entry?.blocked) === undefined ? {} : { blocked: marketBlockedOf(entry?.blocked) }),
      ...(entry?.installedBlocked === undefined
        ? {}
        : { installedBlocked: marketBlockedOf(entry.installedBlocked) }),
      ...(entry?.spec === undefined ? {} : { spec: entry.spec }),
      ...(entry?.pkg === undefined ? {} : { pkg: entry.pkg }),
    });
    const shown: MarketState = depsOnly ? 'installed' : state;
    const noticeKey = noticeKeyOf(decision);
    const level = decision.level;
    const displayKey =
      decision.status === 'update-available'
        ? 'panels.market.moduleOutdated'
        : decision.status === 'deps-newer'
          ? 'panels.market.depsHaveUpdate'
          : undefined;
    const updateDependency = decision.fix.action === 'update-dep';
    const dependencyIds = updateDependency
      ? (capability?.needs ?? [])
          .filter((need) => need.status === 'outdated' && (need.command !== undefined || need.release === true))
          .map((need) => need.id)
      : [];
    const updateFix = decision.fix.action === 'update' || decision.fix.action === 'update-dep';
    const askAgent = decision.fix.action === 'ask-agent' && decision.status !== 'mount-failed';
    const installDeps = decision.fix.action === 'install-dep';
    const missingCommands = askAgent
      ? (capability?.needs ?? []).flatMap((need) => need.missing ?? [])
      : [];
    const noticeParams =
      decision.noticeParams === undefined
        ? undefined
        : decision.notices[0] === 'version-needs-host'
          ? { ...decision.noticeParams, host: hostLabel() }
          : decision.noticeParams;
    const note =
      drifted && entry?.declared !== undefined
        ? ({
            key: 'panels.market.configDriftedNote',
            params: { declared: entry.declared, installed: entry.installed },
            tone: 'alert',
          } as const)
        : noteOf(shown, capability, manifest);
    const builtinBroken = (capability?.needs ?? []).some((need) => {
      if (need.status !== 'missing') return false;
      const declared = manifest.needs?.find(
        (item) => item.kind === need.kind && item.name === need.name,
      );
      return (
        declared !== undefined &&
        (declared.kind === 'extension' || declared.kind === 'lib') &&
        (declared.sources ?? []).some((source) => source.kind === 'builtin')
      );
    });
    const hint: MarketHint | undefined =
      askAgent && decision.notices.includes('missing-command')
        ? { key: 'panels.market.noExecutableCommand' }
        : moduleUpdate?.blocked !== undefined
          ? updateBlockHintOf(moduleUpdate.blocked)
        : shown === 'unknown' || shown === 'unchecked'
          ? { key: 'panels.market.uncheckedHint' }
          : shown === 'inactive'
            ? { key: 'panels.market.moduleRestartHint' }
            : undefined;
    rows.push({
      id: manifest.id,
      titleKey: manifest.titleKey,
      state: shown,
      level: drifted ? ('attention' as const) : level,
      ...(displayKey === undefined ? {} : { stateKey: displayKey }),
      ...(noticeKey === undefined ? {} : { noticeKey }),
      ...(noticeParams === undefined ? {} : { noticeParams }),
      ...(updateFix ? { updateFix } : {}),
      ...(updateDependency ? { updateDependency } : {}),
      ...(dependencyIds.length === 0 ? {} : { dependencyIds }),
      ...(askAgent ? { askAgent } : {}),
      ...(installDeps ? { installDeps } : {}),
      ...(missingCommands.length === 0 ? {} : { missingCommands }),
      ...(drifted
        ? { stateKey: 'panels.market.pluginVersionMismatch' }
        : capability?.released === true
          ? { stateKey: 'panels.market.removed' }
        : entry === undefined && shown === 'missing'
          ? install === false && undeclared !== undefined
            ? { stateKey: 'panels.market.cannotInstall' }
            : { stateKey: 'panels.market.notInstalled' }
          : {}),
      canInstall:
        capability?.released === true
          ? install || reAdopt
          : !depsOnly &&
            !builtinBroken &&
            state !== 'installed' &&
            levelOfState(state, entry !== undefined) !== 'unusable' &&
            (install || reAdopt),
      canUpdate: onMachine && isOutdated(capability),
      canUninstall: entry !== undefined || isOnMachine(state),
      ...(staleDeps.length === 0 ? {} : { staleDeps: staleDeps.length }),
      ...(hint === undefined ? {} : { hint }),
      ...(entry === undefined
        ? {}
        : { version: { installed: entry.installed, ...(entry.latest === undefined ? {} : { latest: entry.latest }) } }),
      ...(moduleUpdate === undefined ? {} : { moduleUpdate }),
      ...(entry?.market === undefined ? {} : { market: entry.market }),
      ...(entry?.pkg === undefined
        ? entry?.market === undefined
          ? {}
          : { pkg: entry.market.pkg }
        : { pkg: entry.pkg }),
      ...(entry?.spec === undefined ? {} : { spec: entry.spec }),
      ...(entry?.registry === undefined ? {} : { registry: entry.registry }),
      ...(entry?.market === undefined ? {} : { removeViaBundle: true }),
      ...(drifted && entry?.declared !== undefined && driftPkg !== undefined
        ? { reinstall: `${driftPkg}@${entry.declared}` }
        : {}),
      ...(moduleUpdate === undefined ? (note === undefined ? {} : { note }) : {}),
      ...(capability?.status === 'failed'
        ? {
            stateKey: 'panels.market.startupFailed',
            problem: {
              kind: 'startup' as const,
              ...(capability.detail === undefined ? {} : { detail: capability.detail }),
            },
          }
        : {}),
      ...(local ? { local: true } : {}),
      defaultShown: defaults.has(manifest.id),
      defaultChanged: changed[manifest.id] ?? 0,
    });
  }
  return rows;
}
