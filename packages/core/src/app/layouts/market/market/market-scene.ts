import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Translate, UnitManifest } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { useCapabilityMap, type CapabilityMapView } from '@/shared/hooks/runtime/use-capability-gate';
import type { WorkbenchSelfUpdate } from '@/kernel/contract/bundle-install';
import type { InstalledWorkbenchModule, MarketRow, ModuleUpdateMap, SharedRow } from '../../rightbar/market-rows/market-rows';
import { marketUpdatesOf, withClientRefusals } from '../../rightbar/market-rows/market-rows';
import type { MarketNameMap, TitleResolve } from '../../rightbar/market-rows/market-names';
import type { MarketFailure } from '../../rightbar/market-rows/market-row-types';
import { marketNamesOf, useHeldRow } from '../../rightbar/market-rows/market-view-text';
import { heldIdOf, pinnedRowOf, removingIdOf, type Pending } from '../../rightbar/market-rows/market-pending-rows';
import { marketPluginReadOf } from '../../rightbar/market-rows/market-plugins-held';
import { workbenchRow } from '../../rightbar/market-rows/market-workbench-row';
import { marketUnitUsableOf } from '../../rightbar/market-rows/market-unit-usable';
import { marketSceneRowsOf, type MarketRefusal, type MarketSceneInput as MarketSceneRowsInput } from './market-scene-rows';
import { useMarketProjection, useMarketDisplay } from '../../rightbar/hooks/use-market-display';
import { useMarketReadRequest } from '../../rightbar/hooks/use-market-read-request';
import { useMarketJournal, useMarketSnapshot, useMarketSnapshotRefresh } from '../../rightbar/hooks/use-market-snapshot';
import { snapshotNoticeCardOf } from '../../rightbar/failure/market-problem-card';
import type { MarketDisplayState, MarketReadProblems, MarketReadState } from '../../rightbar/market-rows/market-display';
import { useSettleHold, useSelfUpdateBusyRefresh } from '../../rightbar/market-state/market-settle-hold';
import { useModuleVersions, type ModuleVersionsView } from './use-module-versions';
import type { MarketReloadOptions } from './use-market-reload';

export { marketUnitUsableOf } from '../../rightbar/market-rows/market-unit-usable';

export interface MarketSceneReadInput extends MarketSceneRowsInput {
  readonly self?: MarketRow | undefined;
  readonly pluginList?: readonly MarketRow[] | undefined;
}

export interface MarketScene {
  readonly catalog: readonly UnitManifest[];
  readonly effective: CapabilityMap | null;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly installedList: readonly MarketRow[];
  readonly listedIds: ReadonlySet<string>;
  readonly displayRows: readonly MarketRow[];
  readonly unitUsable: ReadonlyMap<string, boolean>;
}

export function marketSceneOf(input: MarketSceneReadInput): MarketScene {
  const scene = marketSceneRowsOf(input);
  return {
    ...scene,
    displayRows: [
      ...(input.self === undefined ? [] : [input.self]),
      ...scene.rows,
      ...scene.installedList,
      ...(input.pluginList ?? []),
    ],
    unitUsable: marketUnitUsableOf(input.capabilities),
  };
}

export function useUnitsValue<T>(units: ClientUnitRegistry, read: (source: ClientUnitRegistry) => T): T {
  const subscribe = useCallback((listener: () => void) => units.subscribe(listener), [units]);
  const revision = useCallback(() => units.version(), [units]);
  useSyncExternalStore(subscribe, revision);
  return read(units);
}

export interface MarketRead {
  readonly versions: ModuleVersionsView;
  readonly manifests: readonly UnitManifest[];
  readonly installable: ReadonlySet<string> | null | undefined;
  readonly manifestProblem: ReturnType<ClientUnitRegistry['manifestReadProblem']>;
  readonly capability: CapabilityMapView;
  readonly refusals: readonly MarketRefusal[];
  readonly installed: readonly InstalledWorkbenchModule[] | undefined;
  readonly names: MarketNameMap;
}

export function useMarketRead(units: ClientUnitRegistry, t: Translate, titleOf: TitleResolve): MarketRead {
  const manifests = useUnitsValue(units, (source) => source.manifests());
  const installable = useUnitsValue(units, (source) => source.installable());
  const manifestProblem = useUnitsValue(units, (source) => source.manifestReadProblem());
  const versions = useModuleVersions();
  const capability = useCapabilityMap(0);
  const refusals = units.refusals();
  const installed =
    versions.modules === null ? undefined : withClientRefusals(versions.modules, refusals);
  const names = marketNamesOf(t, installed ?? [], titleOf);
  return { versions, manifests, installable, manifestProblem, capability, refusals, installed, names };
}

export interface MarketEntryScene {
  readonly versions: ModuleVersionsView;
  readonly displayRows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly checking: boolean;
  readonly display: MarketDisplayState;
  readonly snapshotPhase: string;
}

export function useMarketEntryScene(
  units: ClientUnitRegistry,
  t: Translate,
  titleOf: TitleResolve,
): MarketEntryScene {
  const { versions, manifests, installable, capability, refusals, installed, names } = useMarketRead(units, t, titleOf);
  const pluginRead = marketPluginReadOf(versions.plugins, new Set<string>(), {});
  const self = workbenchRow(versions.workbench, versions.selfUpdate, null);
  const scene = marketSceneOf({
    manifests,
    installable,
    capabilities: capability.capabilities,
    updates: marketUpdatesOf(versions.modules),
    installed,
    refusals,
    names,
    pluginList: pluginRead.rows,
    ...(self === undefined ? {} : { self }),
  });
  const checking = capability.checking || versions.checking || capability.checkedAt === null;
  const displayRows = scene.displayRows;
  const shared = scene.shared;
  const snapshotRead = useMarketSnapshot(0);
  const display = useMarketProjection({ snapshotRead, rows: displayRows, shared, checking });
  return { versions, displayRows, shared, checking, display, snapshotPhase: snapshotRead.phase };
}

export interface MarketViewLiveInput {
  readonly t: Translate;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly self?: MarketRow | undefined;
  readonly installedList?: readonly MarketRow[];
  readonly pluginList?: readonly MarketRow[];
  readonly checking: boolean;
  readonly pending: Pending | null;
  readonly pinned?: MarketRow | undefined;
  readonly removing?: string | null | undefined;
  readonly names?: MarketNameMap | undefined;
  readonly setPending: (next: Pending | null) => void;
  readonly setFailed: (next: MarketFailure | null) => void;
  readonly readProblems?: MarketReadProblems | undefined;
  readonly capabilities: CapabilityMap | null;
  readonly selfUpdate: WorkbenchSelfUpdate | null | undefined;
  readonly onChanged: (options?: MarketReloadOptions) => void;
}

export function useMarketViewLive(input: MarketViewLiveInput): {
  readonly display: MarketDisplayState;
  readonly displayNotice: string | null;
  readonly noticeCard: ReturnType<typeof snapshotNoticeCardOf>;
  readonly retrySnapshot: () => void;
} {
  const retrySnapshot = useMarketSnapshotRefresh();
  const readState = useMemo<MarketReadState>(
    () => ({ problems: input.readProblems, capabilities: input.capabilities }),
    [input.readProblems, input.capabilities],
  );
  const [journalTick, setJournalTick] = useState(0);
  const journalRead = useMarketJournal(journalTick);
  const display = useMarketDisplay({
    rows: input.rows,
    shared: input.shared,
    self: input.self,
    installedList: input.installedList,
    pluginList: input.pluginList,
    checking: input.checking,
    readState,
    journalRead,
    pending: input.pending,
    ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
    ...(input.removing === undefined ? {} : { removing: input.removing }),
    ...(input.names === undefined ? {} : { names: input.names }),
  });
  useEffect(() => {
    const journalTimer = setInterval(() => {
      setJournalTick((value) => value + 1);
    }, 300);
    const snapshotTimer = setInterval(() => {
      retrySnapshot();
    }, 1500);
    return () => {
      clearInterval(journalTimer);
      clearInterval(snapshotTimer);
    };
  }, [retrySnapshot]);
  useMarketReadRequest(display, input.onChanged);
  const displayNotice =
    display.notice === null || display.notice.kind === 'snapshot-error'
      ? null
      : display.notice.kind === 'journal-error'
        ? input.t('panels.market.journalError')
        : display.notice.text;
  const noticeCard = snapshotNoticeCardOf(input.t, display);
  useSettleHold({
    pending: input.pending,
    t: input.t,
    onChanged: input.onChanged,
    selfUpdate: input.selfUpdate,
    setPending: input.setPending,
    setFailed: input.setFailed,
  });
  useSelfUpdateBusyRefresh(input.selfUpdate?.busy === true, input.onChanged);
  return { display, displayNotice, noticeCard, retrySnapshot };
}

export interface MarketPageSceneInput {
  readonly t: Translate;
  readonly titleOf: TitleResolve;
  readonly manifests: readonly UnitManifest[];
  readonly installable: ReadonlySet<string> | null | undefined;
  readonly capabilities: CapabilityMap | null;
  readonly updates: ModuleUpdateMap | undefined;
  readonly installed: readonly InstalledWorkbenchModule[] | undefined;
  readonly refusals: readonly MarketRefusal[] | undefined;
  readonly defaults: readonly string[];
  readonly changed: Readonly<Record<string, number>>;
  readonly pending: Pending | null;
  readonly failed: MarketFailure | null;
  readonly heldPlugins: ReadonlySet<string>;
  readonly pluginList: readonly MarketRow[];
  readonly self?: MarketRow | undefined;
}

export interface MarketPageScene {
  readonly names: MarketNameMap;
  readonly effective: CapabilityMap | null;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly installedList: readonly MarketRow[];
  readonly unitUsable: ReadonlyMap<string, boolean>;
  readonly steady: ReturnType<typeof useHeldRow>;
  readonly pinned: MarketRow | undefined;
  readonly removing: string | null;
  readonly busyId: string | null;
}

export function useMarketScene(input: MarketPageSceneInput): MarketPageScene {
  const {
    t,
    titleOf,
    manifests,
    installable,
    capabilities,
    updates,
    installed,
    refusals,
    defaults,
    changed,
    pending,
    failed,
    heldPlugins,
    pluginList,
    self,
  } = input;
  const names = marketNamesOf(t, installed ?? [], titleOf);
  const removing = removingIdOf(pending, failed);
  const steady = useHeldRow(pending, (id) => manifests.some((manifest) => manifest.id === id));
  const pinned = pinnedRowOf(pending, steady.held);
  const busyId = heldIdOf(pending, steady.held);
  const scene = marketSceneOf({
    manifests,
    installable,
    capabilities,
    updates,
    installed,
    refusals,
    names,
    defaults,
    changed,
    held: heldPlugins,
    pinnedId: pinned?.id ?? null,
    removingId: removing,
    pluginList,
    ...(self === undefined ? {} : { self }),
  });
  return {
    names,
    effective: scene.effective,
    rows: scene.rows,
    shared: scene.shared,
    installedList: scene.installedList,
    unitUsable: scene.unitUsable,
    steady,
    pinned,
    removing,
    busyId,
  };
}
