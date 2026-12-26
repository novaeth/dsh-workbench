import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { UnitManifest } from '@dsh-workbench/shared';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';

import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';

import { MIN_BUSY_MS } from '@dsh-workbench/shared';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';

import type { MarketReadProblems } from '../market-rows/market-display';
import { useMarketChecks } from '../market-check/use-market-checks';

import { useSelfUpdateTold } from '../market-state/market-settle-hold';
import { useMarketTransient } from '../market-state/market-transient-state';
import { useMarketDetail } from '../hooks/use-market-detail';
import { detailDependenciesFor } from '../market-detail/market-detail-deps';
import { marketPluginReadOf } from '../market-rows/market-plugins-held';
import type { MarketCheckState } from '../market-check/market-check';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import type { InstalledWorkbenchModule, MarketRow } from '../market-rows/market-rows';
import { useMarketScene, useMarketViewLive } from '../../market/market/market-scene';
import type { MarketRefusal } from '../../market/market/market-scene-rows';
import { MarketSceneView } from './market-scene-view';
import type { TitleResolve } from '../market-rows/market-names';
import { workbenchRow } from '../market-rows/market-workbench-row';
import type { ModuleUpdateMap } from '../market-rows/market-rows';
import type { WorkbenchSelfUpdate, WorkbenchVersion } from '@/kernel/contract/bundle-install';
import { marketActOf } from '../market-state/market-act';
import { usePublishMarketBusy } from '../market-state/market-busy';
import { useMarketDefault } from '../hooks/use-market-default';
import type { VersionsCheck, VersionsPart } from '../../market/market/use-module-versions';
import type { MarketReloadOptions } from '../../market/market/use-market-reload';

export interface MarketViewProps {
  readonly t: Translate;
  readonly titleOf: TitleResolve;
  readonly manifests: readonly UnitManifest[];
  readonly installable?: ReadonlySet<string> | null | undefined;
  readonly capabilities: CapabilityMap | null;
  readonly runtimePluginMarket?: boolean | undefined;
  readonly check: MarketCheckState;
  readonly onChanged: (options?: MarketReloadOptions) => void;
  readonly onPending?: ((pending: boolean) => void) | undefined;
  readonly updates?: ModuleUpdateMap | undefined;
  readonly modulesCheck?: VersionsCheck | undefined;
  readonly pluginsCheck?: VersionsCheck | undefined;
  readonly workbenchCheck?: VersionsCheck | undefined;
  readonly onCheckWorkbench?: (() => void) | undefined;
  readonly marketProblem?: boolean | undefined;
  readonly onCheck?: ((part: VersionsPart) => void) | undefined;
  readonly installed?: readonly InstalledWorkbenchModule[] | undefined;
  readonly refusals?: readonly MarketRefusal[] | undefined;
  readonly unreadable?: readonly { readonly pkg: string; readonly reason: string }[] | undefined;
  readonly readProblems?: MarketReadProblems | undefined;
  readonly workbench?: WorkbenchVersion | null | undefined;
  readonly selfUpdate?: WorkbenchSelfUpdate | null | undefined;
  readonly plugins?: readonly InstalledPlugin[] | null | undefined;
  readonly defaults?: readonly string[] | undefined;
  readonly changed?: Readonly<Record<string, number>> | undefined;
  readonly onDetailChange?: ((open: boolean) => void) | undefined;
  readonly onBuildModule?: (() => void) | undefined;
}


function workbenchSelfOf(input: {
  readonly workbench: WorkbenchVersion | null | undefined;
  readonly selfUpdate?: WorkbenchSelfUpdate | null | undefined;
  readonly toldAt?: string | null | undefined;
}): MarketRow | undefined {
  return workbenchRow(input.workbench, input.selfUpdate, input.toldAt);
}

function useMarketSceneViewState(props: MarketViewProps) {
  const { t, titleOf, manifests, installable, capabilities, check } = props;
  const { onChanged, onPending, updates, modulesCheck } = props;
  const { pluginsCheck, marketProblem = false, onCheck, installed, refusals } = props;
  const { readProblems, selfUpdate, workbench, plugins, defaults = [], changed = {}, onDetailChange } = props;
  const { pending, setPending, confirming, setConfirming, failed, setFailed, notice, setNotice } =
    useMarketTransient({ onPending });
  const { rows: pluginList, held: heldPlugins } = marketPluginReadOf(
    plugins ?? null,
    new Set(defaults),
    changed,
  );
  const selfUpdateTold = useSelfUpdateTold(selfUpdate, true);
  const self = workbenchSelfOf({ workbench, selfUpdate, toldAt: selfUpdateTold });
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
      pluginList,
      ...(self === undefined ? {} : { self }),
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
  const { display, displayNotice, noticeCard, retrySnapshot } = useMarketViewLive({
    t,
    rows,
    self,
    installedList,
    pluginList,
    shared,
    checking: check.rowChecking,
    pending,
    pinned,
    removing,
    names,
    setPending,
    setFailed,
    readProblems,
    capabilities: effective,
    selfUpdate,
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
  const { checks, recheck, rechecking: checkingShown } = useMarketChecks({ t, installed, plugins, modulesCheck, pluginsCheck, pending, onCheck, onChanged, setFailed, check, marketProblem });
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
    manifests,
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
      t={t}
      runtimePluginMarket={runtimePluginMarket}
      self={self}
      shown={shown}
      display={display}
      pluginList={pluginList}
      installedList={installedList}
      unreadable={unreadable}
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
      workbenchCheck={props.workbenchCheck}
      onCheckWorkbench={props.onCheckWorkbench}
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
      settled={props.check.settled}
      nothing={nothing}
      onBuildModule={onBuildModule}
      onBack={() => setDetailId(null)}
    />
  );
}
