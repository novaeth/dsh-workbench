import type { ReactNode, Translate } from '@dsh-workbench/shared';
import type { FailureCardExtras, FailureCardModel } from '../failure/failure-card-text';
import type { MarketAct } from '../market-state/market-act';
import type { MarketFailure, MarketRow } from '../market-rows/market-row-types';
import type { MarketDisplayState } from '../market-rows/market-display';
import type { Pending } from '../market-rows/market-pending-rows';
import type { DetailDependency } from '../market-detail/market-detail-deps';
import type { SharedRow } from '../market-detail/market-shared-rows';
import type { VersionsCheck, VersionsPart } from '../../market/market/use-module-versions';
import type { UnreadableModuleRow } from './market-unreadable-text';

export interface MarketListView {
  readonly self: MarketRow | undefined;
  readonly shown: readonly MarketRow[];
  readonly pluginList: readonly MarketRow[];
  readonly installedList: readonly MarketRow[];
  readonly unreadable: readonly UnreadableModuleRow[];
  readonly nothing: boolean;
  readonly runtimePluginMarket?: boolean | undefined;
}

export interface MarketDisplayView {
  readonly display?: MarketDisplayState | undefined;
  readonly pending: Pending | null;
  readonly failed: MarketFailure | null;
  readonly notice: string | null;
  readonly noticeAction?: 'retry' | 'repair' | 'dismiss' | undefined;
  readonly noticeCard?: (FailureCardModel & FailureCardExtras) | undefined;
  readonly snapshotRetrying?: boolean | undefined;
}

export interface MarketChecksView {
  readonly checks: Readonly<Record<VersionsPart, ReactNode>>;
  readonly workbenchCheck?: VersionsCheck | undefined;
  readonly onCheckWorkbench?: (() => void) | undefined;
  readonly settled: boolean;
}

export interface MarketDetailView {
  readonly detailRow: MarketRow | undefined;
  readonly detailShared: SharedRow | undefined;
  readonly detailDependencies: readonly DetailDependency[];
  readonly onBack: () => void;
  readonly confirming: string | null;
  readonly confirmingRow: MarketRow | undefined;
  readonly rowById: ReadonlyMap<string, MarketRow>;
}

export interface MarketActionsView {
  readonly act: MarketAct;
  readonly onOpenDetail: (id: string) => void;
  readonly onConfirming: (id: string | null) => void;
  readonly setDefault: (id: string, next: boolean) => Promise<void>;
  readonly boardBusy: boolean;
  readonly onRecheck: () => void;
  readonly rechecking: boolean;
  readonly onNoticeAction?: (() => void) | undefined;
  readonly onSnapshotRetry?: (() => void) | undefined;
  readonly onBuildModule?: (() => void) | undefined;
}

export interface MarketViewState {
  readonly t: Translate;
  readonly list: MarketListView;
  readonly display: MarketDisplayView;
  readonly checks: MarketChecksView;
  readonly detail: MarketDetailView;
  readonly actions: MarketActionsView;
}
