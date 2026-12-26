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
import {
  dotOfLevel,
  dotOfState,
  dotTable,
  toneOfDot,
  type MarketDot,
  type MarketTone,
} from './market-level';
import { supplyNeedsOf, type Translate, type UnitManifest } from '@dsh-workbench/shared';
import { moduleSourceFields } from './market-source-fields';
import { projectMarketRow } from './market-row-projection';
import type {
  MarketRow,
  MarketRowAction,
  MarketState,
  ModuleUpdate,
} from './market-row-types';
import { workbenchActionsOf } from './market-workbench-row';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';

export type {
  MarketHint,
  MarketHintKey,
  MarketNote,
  MarketRow,
  MarketRowAction,
  MarketState,
  ModuleUpdate,
} from './market-row-types';
export type { SharedRow, SharedState } from '../market-detail/market-shared-rows';
export { SHARED_DOT, SHARED_STATE_KEY, sharedActions, sharedRows } from '../market-detail/market-shared-rows';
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
  blocked: { key: 'panels.market.dshIncompatible' },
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

const SWITCH_LOCKED: ReadonlySet<MarketState> = new Set(['unusable', 'broken', 'blocked']);

export function marketDotOf(row: MarketRow): MarketDot {
  if (row.level !== undefined && row.state !== 'checking') return dotOfLevel(row.level);
  if (row.state === 'missing' && row.version?.installed !== undefined) return 'error';
  return dotOfState(row.state);
}

export function marketToneOf(row: MarketRow): MarketTone {
  return toneOfDot(marketDotOf(row));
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
      ...moduleSourceFields(module),
    };
  }
  return next;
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
    const entry = updates[manifest.id];
    if (capability?.released === true && entry !== undefined) continue;
    rows.push(
      projectMarketRow({
        source: 'catalog',
        manifest,
        capabilities,
        entry,
        defaults,
        changed,
        held,
      }),
    );
  }
  return rows;
}
