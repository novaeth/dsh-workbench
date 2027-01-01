import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';
import type { ProvisionReply } from '@dsh-workbench/shared/contract/protocol/provision';

import type { Translate } from '@dsh-workbench/shared';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';

import type { MarketReadProblems } from '../market-rows/market-display';
import { useMarketChecks } from '../market-check/use-market-checks';
import { useSelfUpdateTold } from '../market-state/market-settle-hold';
import { useMarketTransient } from '../market-state/market-transient-state';
import { useMarketDetail } from '../hooks/use-market-detail';
import { detailDependenciesFor } from '../market-detail/market-detail-deps';
import type { MarketCheckState } from '../market-check/market-check';
import { useMarketScene, useMarketViewLive, type MarketRead } from '../market/market-scene';
import { marketActOf } from '../market-state/market-act';
import { useMarketDefault } from '../hooks/use-market-default';
import type { VersionsCheck, VersionsPart } from '../market/use-module-versions';
import type { MarketReloadOptions } from '../market/use-market-reload';
import type { MarketViewState } from './market-view-state';

export interface MarketViewInput {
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

export function useMarketViewState(input: MarketViewInput): MarketViewState {
  const { t, read, check } = input;
  const { onChanged, onPending, modulesCheck } = input;
  const { pluginsCheck, marketProblem = false, onCheck, readProblems } = input;
  const { unreadable = [], defaults = [], changed = {}, onDetailChange } = input;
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
  const provision = useHostWrite<ProvisionReply>({ channel: 'provision', networkText: t('panels.failed') });
  const { pending: defaultPending, setDefault } = useMarketDefault({
    t,
    defaults,
    changed,
    setNotice,
  });
  const { busy: boardBusy } = useVisibleBusy(defaultPending);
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
  const { checks, recheck, rechecking } = useMarketChecks({
    t,
    installed: read.installed,
    plugins: read.versions.plugins,
    modulesCheck,
    pluginsCheck,
    pending,
    onCheck,
    onChanged,
    setFailed,
    check,
    marketProblem,
  });
  return {
    t,
    list: {
      self: display.self,
      shown: display.marketRows,
      pluginList: display.pluginList,
      installedList: display.installedList,
      unreadable,
      nothing: display.marketRows.length === 0,
      runtimePluginMarket: input.runtimePluginMarket,
    },
    display: {
      display,
      pending,
      failed,
      notice: displayNotice ?? notice,
      noticeAction: display.notice?.action,
      noticeCard,
      snapshotRetrying: display.snapshotRetrying,
    },
    checks: {
      checks,
      workbenchCheck: input.workbenchCheck,
      onCheckWorkbench: input.onCheckWorkbench,
      settled: check.settled,
    },
    detail: {
      detailRow,
      detailShared,
      detailDependencies:
        detailRow === undefined ? [] : detailDependenciesFor(effective, read.manifests, detailRow.id),
      onBack: () => setDetailId(null),
      confirming,
      confirmingRow,
      rowById,
    },
    actions: {
      act,
      onOpenDetail: setDetailId,
      onConfirming: setConfirming,
      setDefault,
      boardBusy,
      onRecheck: recheck,
      rechecking,
      onNoticeAction: () => onChanged(),
      onSnapshotRetry: retrySnapshot,
      onBuildModule: input.onBuildModule,
    },
  };
}
