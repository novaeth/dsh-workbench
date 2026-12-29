import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';

import { MIN_BUSY_MS } from '@dsh-workbench/shared';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';

import type { MarketReadProblems } from '../market-rows/market-display';
import { useMarketChecks } from '../market-check/use-market-checks';

import { useSelfUpdateTold } from '../market-state/market-settle-hold';
import { useMarketTransient } from '../market-state/market-transient-state';
import { useMarketDetail } from '../hooks/use-market-detail';
import { detailDependenciesFor } from '../market-detail/market-detail-deps';
import type { MarketCheckState } from '../market-check/market-check';
import { useMarketScene, useMarketViewLive, type MarketRead } from '../../market/market/market-scene';
import { MarketSceneView } from './market-scene-view';
import { marketActOf } from '../market-state/market-act';
import { useMarketDefault } from '../hooks/use-market-default';
import type { VersionsCheck, VersionsPart } from '../../market/market/use-module-versions';
import type { MarketReloadOptions } from '../../market/market/use-market-reload';

export interface MarketViewProps {
  readonly t: Translate;
  readonly read: MarketRead;
  readonly runtimePluginMarket?: boolean | undefined;
  readonly check: MarketCheckState;
  readonly onChanged: (options?: MarketReloadOptions) => void;
  readonly onPending?: ((pending: boolean) => void) | undefined;
  readonly modulesCheck?: VersionsCheck | undefined;
  readonly pluginsCheck?: VersionsCheck | undefined;
  readonly workbenchCheck?: VersionsCheck | undefined;
  readonly onCheckWorkbench?: (() => void) | undefined;
  readonly marketProblem?: boolean | undefined;
  readonly onCheck?: ((part: VersionsPart) => void) | undefined;
  readonly unreadable?: readonly { readonly pkg: string; readonly reason: string }[] | undefined;
  readonly readProblems?: MarketReadProblems | undefined;
  readonly defaults?: readonly string[] | undefined;
  readonly changed?: Readonly<Record<string, number>> | undefined;
  readonly onDetailChange?: ((open: boolean) => void) | undefined;
  readonly onBuildModule?: (() => void) | undefined;
}

function useMarketSceneViewState(props: MarketViewProps) {
  const { t, read, check } = props;
  const { onChanged, onPending, modulesCheck } = props;
  const { pluginsCheck, marketProblem = false, onCheck, readProblems } = props;
  const { defaults = [], changed = {}, onDetailChange } = props;
  const { pending, setPending, confirming, setConfirming, failed, setFailed, notice, setNotice } =
    useMarketTransient({ onPending });
  const selfUpdateTold = useSelfUpdateTold(read.versions.selfUpdate, true);
  const { scene, pluginList, self, steady, pinned, removing } = useMarketScene({
    read,
    defaults,
    changed,
    pending,
    failed,
    toldAt: selfUpdateTold,
  });
  const { effective, rows, shared, installedList } = scene;
  const provision = useHostWrite({ channel: 'provision', networkText: t('panels.failed') });
  const { pending: defaultPending, setDefault } = useMarketDefault({
    t,
    defaults,
    changed,
    setNotice,
  });
  const { busy: boardBusy } = useVisibleBusy(defaultPending, MIN_BUSY_MS);
  const { display, displayNotice, noticeCard, retrySnapshot } = useMarketViewLive({
    t,
    rows,
    self,
    installedList,
    pluginList,
    shared,
    checking: read.checking,
    pending,
    pinned,
    removing,
    names: read.names,
    setPending,
    setFailed,
    readProblems,
    capabilities: effective,
    selfUpdate: read.versions.selfUpdate,
    onChanged,
  });
  const rowById = new Map(display.marketRows.map((row) => [row.id, row] as const));
  const confirmingRow = confirming === null ? undefined : rowById.get(confirming);
  const { setDetailId, detailRow, detailShared } = useMarketDetail(rowById, shared, onDetailChange);
  const seats = { setPending, setHeld: steady.hold, setConfirming, setFailed, setNotice };
  const act = marketActOf({
    t,
    rowOf: (id) => rowById.get(id),
    seats,
    send: (body) => provision.send(body),
    onChanged,
  });
  const nothing = display.marketRows.length === 0;
  const { checks, recheck, rechecking: checkingShown } = useMarketChecks({ t, installed: read.installed, plugins: read.versions.plugins, modulesCheck, pluginsCheck, pending, onCheck, onChanged, setFailed, check, marketProblem });
  return {
    self: display.self,
    shown: display.marketRows,
    display,
    displayNotice,
    notice,
    noticeCard,
    retrySnapshot,
    pluginList: display.pluginList,
    installedList: display.installedList,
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
    manifests: read.manifests,
  };
}

export function MarketView(props: MarketViewProps) {
  const scene = useMarketSceneViewState(props);
  const {
    t,
    runtimePluginMarket,
    unreadable = [],
    onBuildModule,
    onChanged,
  } = props;
  const { self, shown, display, pluginList, installedList, pending, failed } = scene;
  const { displayNotice, notice, noticeCard, retrySnapshot } = scene;
  const { act, setConfirming, setDefault, boardBusy, checks } = scene;
  const { recheck, checkingShown, setDetailId, detailRow, detailShared } = scene;
  const { confirming, confirmingRow, rowById, nothing } = scene;
  const { effective, manifests } = scene;
  return (
    <MarketSceneView
      scene={{
        t,
        runtimePluginMarket,
        self,
        shown,
        display,
        pluginList,
        installedList,
        unreadable,
        pending,
        failed,
        notice: displayNotice ?? notice,
        noticeAction: display.notice?.action,
        onNoticeAction: () => onChanged(),
        noticeCard,
        onSnapshotRetry: retrySnapshot,
        snapshotRetrying: display.snapshotRetrying,
        act,
        onConfirming: setConfirming,
        setDefault,
        boardBusy,
        checks,
        workbenchCheck: props.workbenchCheck,
        onCheckWorkbench: props.onCheckWorkbench,
        onRecheck: recheck,
        rechecking: checkingShown,
        onOpenDetail: setDetailId,
        detailRow,
        detailDependencies:
          detailRow === undefined ? [] : detailDependenciesFor(effective, manifests, detailRow.id),
        detailShared,
        confirming,
        confirmingRow,
        rowById,
        settled: props.check.settled,
        nothing,
        onBuildModule,
        onBack: () => setDetailId(null),
      }}
    />
  );
}
