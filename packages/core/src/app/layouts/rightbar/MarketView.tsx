import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { UnitManifest } from '@dsh-workbench/shared';
import { useHostWrite } from '@/shared/hooks/use-host-write';

import type { CapabilityMap } from '@/shared/hooks/use-capabilities';

import { MIN_BUSY_MS } from '@dsh-workbench/shared';
import { useVisibleBusy } from '@/shared/hooks/use-visible-busy';

import { marketSettled } from './market-freshness';
import { useMarketDisplay } from './use-market-display';
import type { MarketDisplayState, MarketReadProblems, MarketReadState } from './market-display';
import { useMarketReadRequest } from './use-market-read-request';
import { snapshotNoticeCardOf } from './market-problem-card';
import { useMarketJournal, useMarketSnapshotRefresh } from './use-market-snapshot';
import { useMarketChecks } from './use-market-checks';

import { useSelfUpdateBusyRefresh, useSelfUpdateTold, useSettleHold } from './market-settle-hold';
import { useMarketTransient } from './market-transient-state';
import { useMarketDetail } from './use-market-detail';
import { detailDependenciesFor } from './market-detail-deps';
import { marketNothingOf, marketPluginReadOf } from './market-plugins-held';
import type { MarketFreshness } from './market-freshness';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import type { InstalledWorkbenchModule, MarketRow, SharedRow } from './market-rows';
import { marketSceneRowsOf, type MarketRefusal } from '../market/market-scene-rows';
import { MarketSceneView } from './market-scene-view';
import type { MarketNameMap, TitleResolve } from './market-names';
import { workbenchRow } from './market-workbench-row';
import type { MarketFailure } from './market-row-types';
import type { ModuleUpdateMap } from './market-rows';
import type { WorkbenchSelfUpdate, WorkbenchVersion } from '@/kernel/contract/bundle-install';
import {
  heldIdOf,
  pendingRowOf,
  pinnedRowOf,
  removingIdOf,
  useHeldRow,
  marketNamesOf,
  marketRowMap,
  withPinnedRow,
  type Pending,
} from './market-view-text';
import { marketActOf } from './market-act';
import { useMarketToast } from './use-market-toast';
import { usePublishMarketBusy } from './market-busy';
import { useMarketDefault } from './use-market-default';
import type { VersionsCheck, VersionsPart } from '../market/use-module-versions';
import type { MarketReloadOptions } from '../market/use-market-reload';

export interface MarketViewProps {
  readonly t: Translate;
  readonly titleOf: TitleResolve;
  readonly manifests: readonly UnitManifest[];
  readonly installable?: ReadonlySet<string> | null | undefined;
  readonly capabilities: CapabilityMap | null;
  readonly runtimePluginMarket?: boolean | undefined;
  readonly freshness: MarketFreshness;
  readonly capabilityReady?: boolean | undefined;
  readonly notify?: ((message: string) => void) | undefined;
  readonly onChanged: (options?: MarketReloadOptions) => void;
  readonly onPending?: ((pending: boolean) => void) | undefined;
  readonly updates?: ModuleUpdateMap | undefined;
  readonly modulesCheck?: VersionsCheck | undefined;
  readonly pluginsCheck?: VersionsCheck | undefined;
  readonly marketProblem?: boolean | undefined;
  readonly onCheck?: ((part: VersionsPart) => void) | undefined;
  readonly installed?: readonly InstalledWorkbenchModule[] | undefined;
  readonly refusals?: readonly MarketRefusal[] | undefined;
  readonly unreadable?: readonly { readonly pkg: string; readonly reason: string }[] | undefined;
  readonly readProblems?: MarketReadProblems | undefined;
  readonly readStale?: boolean | undefined;
  readonly installedRead?: boolean | undefined;
  readonly workbench?: WorkbenchVersion | null | undefined;
  readonly selfUpdate?: WorkbenchSelfUpdate | null | undefined;
  readonly plugins?: readonly InstalledPlugin[] | null | undefined;
  readonly defaults?: readonly string[] | undefined;
  readonly changed?: Readonly<Record<string, number>> | undefined;
  readonly onDetailChange?: ((open: boolean) => void) | undefined;
  readonly onBuildModule?: (() => void) | undefined;
}


function useMarketScene(input: {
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
}): {
  readonly names: MarketNameMap;
  readonly catalog: readonly UnitManifest[];
  readonly effective: CapabilityMap | null;
  readonly updateMap: ModuleUpdateMap;
  readonly rows: readonly MarketRow[];
  readonly listedIds: ReadonlySet<string>;
  readonly shared: readonly SharedRow[];
  readonly installedList: readonly MarketRow[];
  readonly byDefault: ReadonlySet<string>;
  readonly steady: ReturnType<typeof useHeldRow>;
  readonly pinned: MarketRow | undefined;
  readonly removing: string | null;
  readonly busyId: string | null;
} {
  const { t, titleOf, manifests, installable, capabilities, updates, installed, refusals, defaults, changed, pending, failed, heldPlugins } = input;
  const names = marketNamesOf(t, installed ?? [], titleOf);
  const removing = removingIdOf(pending, failed);
  const steady = useHeldRow(pending, (id) => manifests.some((manifest) => manifest.id === id));
  const pinned = pinnedRowOf(pending, steady.held);
  const busyId = heldIdOf(pending, steady.held);
  const scene = marketSceneRowsOf({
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
  });
  return {
    names,
    catalog: scene.catalog,
    effective: scene.effective,
    updateMap: updates ?? {},
    rows: scene.rows,
    listedIds: scene.listedIds,
    shared: scene.shared,
    installedList: scene.installedList,
    byDefault: new Set(defaults),
    steady,
    pinned,
    removing,
    busyId,
  };
}

function workbenchSelfOf(input: {
  readonly workbench: WorkbenchVersion | null | undefined;
  readonly selfUpdate?: WorkbenchSelfUpdate | null | undefined;
  readonly toldAt?: string | null | undefined;
}): MarketRow | undefined {
  return workbenchRow(input.workbench, input.selfUpdate, input.toldAt);
}

function useMarketViewLive(input: {
  readonly t: Translate;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly checking: boolean;
  readonly pending: Pending | null;
  readonly setPending: (next: Pending | null) => void;
  readonly setFailed: (next: MarketFailure | null) => void;
  readonly readProblems?: MarketReadProblems | undefined;
  readonly capabilities: CapabilityMap | null;
  readonly selfUpdate: WorkbenchSelfUpdate | null | undefined;
  readonly notify: ((message: string) => void) | undefined;
  readonly onChanged: (options?: MarketReloadOptions) => void;
}): {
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
  const display = useMarketDisplay(input.rows, input.shared, input.checking, readState, journalRead);
  const retryRef = useRef(retrySnapshot);
  useEffect(() => {
    retryRef.current = retrySnapshot;
  }, [retrySnapshot]);
  const wasPending = useRef(false);
  useEffect(() => {
    if (input.pending !== null) {
      wasPending.current = true;
      const journalTimer = setInterval(() => {
        setJournalTick((value) => value + 1);
      }, 300);
      const snapshotTimer = setInterval(() => {
        retryRef.current();
      }, 1500);
      return () => {
        clearInterval(journalTimer);
        clearInterval(snapshotTimer);
      };
    }
    if (!wasPending.current) return undefined;
    wasPending.current = false;
    const timers = [500, 1_500, 3_000, 5_000].map((delay) => setTimeout(() => retryRef.current(), delay));
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [input.pending]);
  useMarketReadRequest(display, input.onChanged);
  useMarketToast({
    pending: input.pending,
    terminal: display.terminal,
    terminalAt: display.terminalAt,
    setPending: input.setPending,
    notify: input.notify,
    t: input.t,
  });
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

function useMarketSceneViewState(props: MarketViewProps) {
  const { t, titleOf, manifests, installable, capabilities, freshness } = props;
  const { capabilityReady = true, notify, onChanged, onPending, updates, modulesCheck } = props;
  const { pluginsCheck, marketProblem = false, onCheck, installed, refusals } = props;
  const { readProblems, selfUpdate, workbench, plugins, defaults = [], changed = {}, onDetailChange } = props;
  const { pending, setPending, confirming, setConfirming, failed, setFailed, notice, setNotice } =
    useMarketTransient({ onPending });
  const { rows: pluginList, held: heldPlugins } = marketPluginReadOf(
    plugins ?? null,
    new Set(defaults),
    changed,
  );
  const { names, effective, rows, shared, installedList, steady, pinned, removing, busyId } =
    useMarketScene({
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
    });
  usePublishMarketBusy(busyId);
  const provision = useHostWrite({ channel: 'provision', networkText: t('panels.failed') });
  const { pending: defaultPending, setDefault } = useMarketDefault({
    t,
    defaults,
    changed,
    setNotice,
  });
  const { busy: boardBusy } = useVisibleBusy(defaultPending, MIN_BUSY_MS);
  const selfUpdateTold = useSelfUpdateTold(selfUpdate, true);
  const pendingRow = pendingRowOf({ pending, removing, rows, names });
  const self = workbenchSelfOf({ workbench, selfUpdate, toldAt: selfUpdateTold });
  const shown = withPinnedRow(pendingRow === undefined ? rows : [...rows, pendingRow], pinned);
  const rowById = marketRowMap(shown, self, installedList, pluginList);
  const confirmingRow = confirming === null ? undefined : rowById.get(confirming);
  const { setDetailId, detailRow, detailShared } = useMarketDetail(rowById, shared, onDetailChange);
  const seats = { setPending, setHeld: steady.hold, setConfirming, setFailed, setNotice, notify };
  const act = marketActOf({
    t,
    rowOf: (id) => rowById.get(id),
    seats,
    send: (body) => provision.send(body),
    onChanged,
  });
  const { display, displayNotice, noticeCard, retrySnapshot } = useMarketViewLive({
    t,
    rows: [...(self === undefined ? [] : [self]), ...shown, ...installedList, ...pluginList],
    shared,
    checking: freshness.checking || !capabilityReady,
    pending,
    setPending,
    setFailed,
    readProblems,
    capabilities: effective,
    selfUpdate,
    notify,
    onChanged,
  });
  const nothing = marketNothingOf(shown, self, installedList, pluginList);
  const { checks, recheck, rechecking: checkingShown } = useMarketChecks({ t, installed, plugins, modulesCheck, pluginsCheck, pending, onCheck, onChanged, setFailed, checking: freshness.checking, marketProblem });
  return {
    self,
    shown,
    display,
    displayNotice,
    notice,
    noticeCard,
    retrySnapshot,
    pluginList,
    installedList,
    pending,
    failed,
    act,
    setConfirming,
    setDefault,
    boardBusy,
    checks,
    recheck,
    checkingShown,
    setDetailId,
    detailRow,
    detailShared,
    confirming,
    confirmingRow,
    rowById,
    nothing,
    effective,
    manifests,
    freshness,
  };
}

export function MarketView(props: MarketViewProps) {
  const scene = useMarketSceneViewState(props);
  const {
    t,
    runtimePluginMarket,
    unreadable = [],
    readStale,
    onBuildModule,
    installedRead,
    onChanged,
  } = props;
  const { self, shown, display, pluginList, installedList, pending, failed } = scene;
  const { displayNotice, notice, noticeCard, retrySnapshot } = scene;
  const { act, setConfirming, setDefault, boardBusy, checks } = scene;
  const { recheck, checkingShown, setDetailId, detailRow, detailShared } = scene;
  const { confirming, confirmingRow, rowById, nothing } = scene;
  const { effective, manifests, freshness } = scene;
  return (
    <MarketSceneView
      t={t}
      runtimePluginMarket={runtimePluginMarket}
      self={self}
      shown={shown}
      display={display}
      pluginList={pluginList}
      installedList={installedList}
      unreadable={unreadable}
      readStale={readStale}
      pending={pending}
      failed={failed}
      notice={displayNotice ?? notice}
      noticeAction={display.notice?.action}
      onNoticeAction={() => onChanged()}
      noticeCard={noticeCard}
      onSnapshotRetry={retrySnapshot}
      snapshotRetrying={display.snapshotRetrying}
      act={act}
      onConfirming={setConfirming}
      setDefault={setDefault}
      boardBusy={boardBusy}
      checks={checks}
      onRecheck={recheck}
      rechecking={checkingShown}
      onOpenDetail={setDetailId}
      detailRow={detailRow}
      detailDependencies={
        detailRow === undefined ? [] : detailDependenciesFor(effective, manifests, detailRow.id)
      }
      detailShared={detailShared}
      confirming={confirming}
      confirmingRow={confirmingRow}
      rowById={rowById}
      settled={marketSettled(freshness, installedRead)}
      nothing={nothing}
      onBuildModule={onBuildModule}
      onBack={() => setDetailId(null)}
    />
  );
}
