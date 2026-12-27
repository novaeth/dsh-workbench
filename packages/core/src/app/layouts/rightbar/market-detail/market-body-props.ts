import type { ReactNode, Translate } from '@dsh-workbench/shared';
import type { FailureCardExtras, FailureCardModel } from '../failure/failure-card-text';
import type { MarketAct } from '../market-state/market-act';
import type { MarketFailure, MarketRow } from '../market-rows/market-row-types';
import type { MarketDisplayState } from '../market-rows/market-display';
import type { Pending } from '../market-rows/market-pending-rows';
import type { DetailDependency } from './market-detail-deps';
import type { SharedRow } from './market-shared-rows';
import type { VersionsCheck, VersionsPart } from '../../market/market/use-module-versions';

export interface MarketBodyProps {
  readonly t: Translate;
  readonly runtimePluginMarket?: boolean | undefined;
  readonly self: MarketRow | undefined;
  readonly shown: readonly MarketRow[];
  readonly display?: MarketDisplayState | undefined;
  readonly pluginList: readonly MarketRow[];
  readonly installedList: readonly MarketRow[];
  readonly unreadable?: readonly { readonly pkg: string; readonly reason: string }[] | undefined;
  readonly pending: Pending | null;
  readonly failed: MarketFailure | null;
  readonly notice: string | null;
  readonly noticeAction?: 'retry' | 'repair' | 'dismiss' | undefined;
  readonly onNoticeAction?: (() => void) | undefined;
  readonly noticeCard?: (FailureCardModel & FailureCardExtras) | undefined;
  readonly onSnapshotRetry?: (() => void) | undefined;
  readonly snapshotRetrying?: boolean | undefined;
  readonly act: MarketAct;
  readonly onConfirming: (id: string | null) => void;
  readonly setDefault: (id: string, next: boolean) => Promise<void>;
  readonly boardBusy: boolean;
  readonly checks: Readonly<Record<VersionsPart, ReactNode>>;
  readonly workbenchCheck?: VersionsCheck | undefined;
  readonly onCheckWorkbench?: (() => void) | undefined;
  readonly onRecheck: () => void;
  readonly rechecking: boolean;
}

export interface MarketBodyExtras {
  readonly onOpenDetail?: ((id: string) => void) | undefined;
  readonly onBuildModule?: (() => void) | undefined;
}

export interface MarketSceneExtras {
  readonly onOpenDetail: (id: string) => void;
  readonly detailRow: MarketRow | undefined;
  readonly detailShared: SharedRow | undefined;
  readonly detailDependencies: readonly DetailDependency[];
  readonly confirming: string | null;
  readonly confirmingRow: MarketRow | undefined;
  readonly rowById: ReadonlyMap<string, MarketRow>;
  readonly settled: boolean;
  readonly nothing: boolean;
  readonly onBack: () => void;
  readonly onBuildModule?: (() => void) | undefined;
}
