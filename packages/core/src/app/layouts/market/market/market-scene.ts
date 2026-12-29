import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Translate, UnitManifest } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { ManifestReadProblem, UnitManifests, UnitManifestsSnapshot } from '@/kernel/client/unit-manifests';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { useCapabilityMap, type CapabilityMapView } from '@/shared/hooks/runtime/use-capability-gate';
import type { WorkbenchSelfUpdate } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstalledWorkbenchModule, MarketRow, ModuleUpdateMap, SharedRow } from '../../rightbar/market-rows/market-rows';
import { marketUpdatesOf, withClientRefusals } from '../../rightbar/market-rows/market-rows';
import type { MarketNameMap, TitleResolve } from '../../rightbar/market-rows/market-names';
import type { MarketFailure } from '../../rightbar/market-rows/market-row-types';
import { marketNamesOf, useHeldRow } from '../../rightbar/market-rows/market-view-text';
import { pinnedRowOf, removingIdOf, type Pending } from '../../rightbar/market-rows/market-pending-rows';
import { marketPluginReadOf } from '../../rightbar/market-rows/market-plugins-held';
import { workbenchRow } from '../../rightbar/market-rows/market-workbench-row';
import { marketUnitUsableOf } from '../../rightbar/display/market-unit-usable';
import { marketSceneRowsOf, type MarketRefusal, type MarketSceneInput as MarketSceneRowsInput, type MarketSceneRows } from './market-scene-rows';
import { useMarketProjection, useMarketDisplay } from '../../rightbar/hooks/use-market-display';
import { useMarketReadRequest } from '../../rightbar/hooks/use-market-read-request';
import { useMarketJournal, useMarketSnapshot, useMarketSnapshotRefresh } from '../../rightbar/hooks/use-market-snapshot';
import { snapshotNoticeCardOf } from '../../rightbar/failure/market-problem-card';
import type { MarketDisplayState, MarketReadProblems, MarketReadState } from '../../rightbar/market-rows/market-display';
import { useSettleHold, useSelfUpdateBusyRefresh } from '../../rightbar/market-state/market-settle-hold';
import { useModuleVersions, type ModuleVersionsView } from './use-module-versions';
import type { MarketReloadOptions } from './use-market-reload';

export { marketUnitUsableOf } from '../../rightbar/display/market-unit-usable';

export interface MarketScene extends MarketSceneRows {
  readonly unitUsable: ReadonlyMap<string, boolean>;
}

export function marketSceneOf(input: MarketSceneRowsInput): MarketScene {
  const scene = marketSceneRowsOf(input);
  return {
    ...scene,
    unitUsable: marketUnitUsableOf(input.capabilities),
  };
}

export function useUnitsValue<T>(units: ClientUnitRegistry, read: (source: ClientUnitRegistry) => T): T {
  const subscribe = useCallback((listener: () => void) => units.subscribe(listener), [units]);
  const revision = useCallback(() => units.version(), [units]);
  useSyncExternalStore(subscribe, revision);
  return read(units);
}

function useManifestSnapshot(manifestReads: UnitManifests): UnitManifestsSnapshot {
  const subscribe = useCallback((listener: () => void) => manifestReads.subscribe(listener), [manifestReads]);
  const snapshot = useCallback(() => manifestReads.snapshot(), [manifestReads]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export interface MarketRead {
  readonly versions: ModuleVersionsView;
  readonly manifests: readonly UnitManifest[];
  readonly installable: ReadonlySet<string> | null | undefined;
  readonly manifestProblem: ManifestReadProblem | null;
  readonly capability: CapabilityMapView;
  readonly refusals: readonly MarketRefusal[];
  readonly installed: readonly InstalledWorkbenchModule[] | undefined;
  readonly names: MarketNameMap;
  readonly updates: ModuleUpdateMap | undefined;
  readonly checking: boolean;
}

export function useMarketRead(
  units: ClientUnitRegistry,
  manifestReads: UnitManifests,
  t: Translate,
  titleOf: TitleResolve,
): MarketRead {
  const manifests = useUnitsValue(units, (source) => source.manifests());
  const manifestSnapshot = useManifestSnapshot(manifestReads);
  const installable = manifestSnapshot.installable;
  const manifestProblem = manifestSnapshot.problem;
  const versions = useModuleVersions();
  const capability = useCapabilityMap(0);
  const refusals = units.refusals();
  const installed =
    versions.modules === null ? undefined : withClientRefusals(versions.modules, refusals);
  const names = marketNamesOf(t, installed ?? [], titleOf);
  const updates = useMemo(() => marketUpdatesOf(versions.modules), [versions.modules]);
  const checking = capability.checking || versions.checking || capability.checkedAt === null;
  return {
    versions,
    manifests,
    installable,
    manifestProblem,
    capability,
    refusals,
    installed,
    names,
    updates,
    checking,
  };
}

export interface MarketSceneInputs {
  readonly defaults: readonly string[];
  readonly changed: Readonly<Record<string, number>>;
  readonly held?: ReadonlySet<string> | undefined;
  readonly pinnedId: string | null;
  readonly removingId: string | null;
  readonly toldAt: string | null | undefined;
}

const NO_HELD: ReadonlySet<string> = new Set();

export const ENTRY_INPUTS: MarketSceneInputs = {
  defaults: [],
  changed: {},
  held: NO_HELD,
  pinnedId: null,
  removingId: null,
  toldAt: null,
};

export interface MarketSceneParts {
  readonly scene: MarketScene;
  readonly pluginList: readonly MarketRow[];
  readonly self: MarketRow | undefined;
}

export function sceneOf(read: MarketRead, inputs: MarketSceneInputs): MarketSceneParts {
  const pluginRead = marketPluginReadOf(
    read.versions.plugins ?? null,
    new Set(inputs.defaults),
    inputs.changed,
  );
  const scene = marketSceneOf({
    manifests: read.manifests,
    installable: read.installable,
    capabilities: read.capability.capabilities,
    updates: read.updates,
    installed: read.installed,
    refusals: read.refusals,
    names: read.names,
    defaults: inputs.defaults,
    changed: inputs.changed,
    held: inputs.held ?? pluginRead.held,
    pinnedId: inputs.pinnedId,
    removingId: inputs.removingId,
  });
  return {
    scene,
    pluginList: pluginRead.rows,
    self: workbenchRow(read.versions.workbench, read.versions.selfUpdate, inputs.toldAt),
  };
}

export interface MarketEntryScene {
  readonly versions: ModuleVersionsView;
  readonly shared: readonly SharedRow[];
  readonly checking: boolean;
  readonly display: MarketDisplayState;
  readonly snapshotPhase: string;
}

export function useMarketEntryScene(
  units: ClientUnitRegistry,
  manifestReads: UnitManifests,
  t: Translate,
  titleOf: TitleResolve,
): MarketEntryScene {
  const read = useMarketRead(units, manifestReads, t, titleOf);
  const { scene, pluginList, self } = sceneOf(read, ENTRY_INPUTS);
  const shared = scene.shared;
  const snapshotRead = useMarketSnapshot(0);
  const display = useMarketProjection({
    snapshotRead,
    rows: scene.rows,
    self,
    installedList: scene.installedList,
    pluginList,
    shared,
    checking: read.checking,
  });
  return { versions: read.versions, shared, checking: read.checking, display, snapshotPhase: snapshotRead.phase };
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
    pinned: input.pinned,
    removing: input.removing,
    names: input.names,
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
  readonly read: MarketRead;
  readonly defaults: readonly string[];
  readonly changed: Readonly<Record<string, number>>;
  readonly pending: Pending | null;
  readonly failed: MarketFailure | null;
  readonly toldAt: string | null | undefined;
}

export interface MarketPageScene extends MarketSceneParts {
  readonly steady: ReturnType<typeof useHeldRow>;
  readonly pinned: MarketRow | undefined;
  readonly removing: string | null;
}

export function useMarketScene(input: MarketPageSceneInput): MarketPageScene {
  const { read, defaults, changed, pending, failed, toldAt } = input;
  const removing = removingIdOf(pending, failed);
  const steady = useHeldRow(pending, (id) => read.manifests.some((manifest) => manifest.id === id));
  const pinned = pinnedRowOf(pending, steady.held);
  const parts = sceneOf(read, {
    defaults,
    changed,
    pinnedId: pinned?.id ?? null,
    removingId: removing,
    toldAt,
  });
  return { ...parts, steady, pinned, removing };
}
