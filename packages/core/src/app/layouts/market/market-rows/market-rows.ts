export {
  installedRows,
  installedIdSet,
  latestCheckSummary,
  refusalReasons,
  refusalRows,
  withClientRefusals,
} from './market-installed-rows';
export type { InstalledWorkbenchModule, LatestCheckSummary } from './market-installed-rows';

import type { ModuleVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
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
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';

export type {
  MarketHint,
  MarketHintKey,
  MarketNote,
  MarketRow,
  MarketRowAction,
  MarketRowKind,
  MarketRowSignal,
  MarketState,
  ModuleUpdate,
} from './market-row-types';
export type { SharedRow, SharedState } from '../market-detail/market-shared-rows';
export { SHARED_DOT, sharedActions, sharedRows } from '../market-detail/market-shared-rows';
export { MARKET_STATE_KEY, sharedStateTextOf, stateTextOf, type MarketRowToken } from './market-row-state';
export type { MarketDot };

const MARKET_STATES: readonly MarketState[] = [
  'checking',
  'installed',
  'inactive',
  'unusable',
  'broken',
  'unsupported',
  'outdated',
  'needs-update',
  'older-on-disk',
  'pending-restart',
  'pending-followup',
  'missing',
  'unchecked',
  'unknown',
  'blocked',
];

export const MARKET_DOT: Readonly<Record<MarketState, MarketDot>> = dotTable(MARKET_STATES, dotOfState);

export type ModuleUpdateMap = Readonly<Record<string, ModuleUpdate>>;

export function marketRowTitle(row: MarketRow, t: Translate): string {
  return row.label ?? t(row.titleKey);
}

const SWITCH_LOCKED: ReadonlySet<MarketState> = new Set(['unusable', 'broken', 'blocked']);

function missingButOnDisk(row: MarketRow): boolean {
  return row.state === 'missing' && row.version?.installed !== undefined;
}

export function marketDotOf(row: MarketRow): MarketDot {
  if (row.level !== undefined && row.state !== 'checking') return dotOfLevel(row.level);
  if (missingButOnDisk(row)) return 'error';
  return dotOfState(row.state);
}

export function marketToneOf(row: MarketRow): MarketTone {
  return toneOfDot(marketDotOf(row));
}

export function marketSwitchLocked(row: MarketRow): boolean {
  if (SWITCH_LOCKED.has(row.state)) return true;
  return missingButOnDisk(row);
}

export function marketActions(row: MarketRow): MarketRowAction[] {
  return [...row.actions];
}

export function updatablePlugins(rows: readonly MarketRow[]): readonly MarketRow[] {
  const updatable = rows.filter((row) => row.actions.includes('update-plugin'));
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
    const entry = updates[manifest.id];
    const row = projectMarketRow({
      source: 'catalog',
      manifest,
      capabilities,
      entry,
      defaults,
      changed,
      held,
    });
    if (row !== undefined) rows.push(row);
  }
  return rows;
}
