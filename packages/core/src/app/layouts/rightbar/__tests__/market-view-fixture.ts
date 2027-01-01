import type { ReactNode, Translate } from '@dsh-workbench/shared';
import type { FailureCardExtras, FailureCardModel } from '../../market/failure/failure-card-text';
import type { MarketAct } from '../../market/market-state/market-act';
import type { MarketFailure, MarketRow } from '../../market/market-rows/market-row-types';
import type { MarketDisplayState } from '../../market/market-rows/market-display';
import type { Pending } from '../../market/market-rows/market-pending-rows';
import type { DetailDependency } from '../../market/market-detail/market-detail-deps';
import type { SharedRow } from '../../market/market-detail/market-shared-rows';
import type { VersionsCheck, VersionsPart } from '../../market/market/use-module-versions';
import type { UnreadableModuleRow } from '../../market/market-sections/market-unreadable-text';
import type { MarketViewState } from '../../market/market-sections/market-view-state';
import type { MarketBody } from '../../market/market-detail/market-body';

export interface MarketSceneFlat {
  readonly t: Translate;
  readonly self?: MarketRow | undefined;
  readonly shown?: readonly MarketRow[] | undefined;
  readonly display?: MarketDisplayState | undefined;
  readonly runtimePluginMarket?: boolean | undefined;
  readonly pluginList?: readonly MarketRow[] | undefined;
  readonly installedList?: readonly MarketRow[] | undefined;
  readonly unreadable?: readonly UnreadableModuleRow[] | undefined;
  readonly pending?: Pending | null | undefined;
  readonly failed?: MarketFailure | null | undefined;
  readonly notice?: string | null | undefined;
  readonly noticeAction?: 'retry' | 'repair' | 'dismiss' | undefined;
  readonly onNoticeAction?: (() => void) | undefined;
  readonly noticeCard?: (FailureCardModel & FailureCardExtras) | undefined;
  readonly onSnapshotRetry?: (() => void) | undefined;
  readonly snapshotRetrying?: boolean | undefined;
  readonly act: MarketAct;
  readonly onConfirming?: ((id: string | null) => void) | undefined;
  readonly setDefault?: ((id: string, next: boolean) => Promise<void>) | undefined;
  readonly boardBusy?: boolean | undefined;
  readonly checks?: Readonly<Record<VersionsPart, ReactNode>> | undefined;
  readonly workbenchCheck?: VersionsCheck | undefined;
  readonly onCheckWorkbench?: (() => void) | undefined;
  readonly onRecheck?: (() => void) | undefined;
  readonly rechecking?: boolean | undefined;
  readonly onOpenDetail?: ((id: string) => void) | undefined;
  readonly onBuildModule?: (() => void) | undefined;
  readonly detailRow?: MarketRow | undefined;
  readonly detailShared?: SharedRow | undefined;
  readonly detailDependencies?: readonly DetailDependency[] | undefined;
  readonly confirming?: string | null | undefined;
  readonly confirmingRow?: MarketRow | undefined;
  readonly rowById?: ReadonlyMap<string, MarketRow> | undefined;
  readonly settled?: boolean | undefined;
  readonly nothing?: boolean | undefined;
  readonly onBack?: (() => void) | undefined;
}

export function stateOf(input: MarketSceneFlat): MarketViewState {
  return {
    t: input.t,
    list: {
      self: input.self,
      shown: input.shown ?? [],
      pluginList: input.pluginList ?? [],
      installedList: input.installedList ?? [],
      unreadable: input.unreadable ?? [],
      nothing: input.nothing ?? false,
      runtimePluginMarket: input.runtimePluginMarket,
    },
    display: {
      display: input.display,
      pending: input.pending ?? null,
      failed: input.failed ?? null,
      notice: input.notice ?? null,
      noticeAction: input.noticeAction,
      noticeCard: input.noticeCard,
      snapshotRetrying: input.snapshotRetrying,
    },
    checks: {
      checks: input.checks ?? { modules: null, plugins: null },
      workbenchCheck: input.workbenchCheck,
      onCheckWorkbench: input.onCheckWorkbench,
      settled: input.settled ?? true,
    },
    detail: {
      detailRow: input.detailRow,
      detailShared: input.detailShared,
      detailDependencies: input.detailDependencies ?? [],
      onBack: input.onBack ?? (() => undefined),
      confirming: input.confirming ?? null,
      confirmingRow: input.confirmingRow,
      rowById: input.rowById ?? new Map<string, MarketRow>(),
    },
    actions: {
      act: input.act,
      onOpenDetail: input.onOpenDetail ?? (() => undefined),
      onConfirming: input.onConfirming ?? (() => undefined),
      setDefault: input.setDefault ?? (async () => undefined),
      boardBusy: input.boardBusy ?? false,
      onRecheck: input.onRecheck ?? (() => undefined),
      rechecking: input.rechecking ?? false,
      onNoticeAction: input.onNoticeAction,
      onSnapshotRetry: input.onSnapshotRetry,
      onBuildModule: input.onBuildModule,
    },
  };
}

export function bodyOf(input: MarketSceneFlat): Parameters<typeof MarketBody>[0] {
  const state = stateOf(input);
  return {
    t: state.t,
    list: state.list,
    display: state.display,
    checks: state.checks,
    actions: state.actions,
  };
}
