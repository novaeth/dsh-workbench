import type { ReactNode, Translate } from '@dsh-workbench/shared';
import type { FailureCardExtras, FailureCardModel } from './failure-card-text';
import type {
  DetailDependency,
  MarketAct,
  MarketDisplayState,
  MarketFailure,
  MarketRow,
  Pending,
  SharedRow,
  VersionsPart,
} from './market-body-types';

export interface MarketBodyProps {
  readonly t: Translate;
  readonly runtimePluginMarket?: boolean | undefined;
  readonly self: MarketRow | undefined;
  readonly shown: readonly MarketRow[];
  readonly display?: MarketDisplayState | undefined;
  readonly pluginList: readonly MarketRow[];
  readonly installedList: readonly MarketRow[];
  readonly unreadable?: readonly { readonly pkg: string; readonly reason: string }[] | undefined;
  readonly readStale?: boolean | undefined;
  readonly pending: Pending | null;
  readonly failed: MarketFailure | null;
  readonly notice: string | null;
  readonly noticeAction?: 'retry' | 'repair' | 'dismiss' | undefined;
  readonly onNoticeAction?: (() => void) | undefined;
  readonly noticeCard?: (FailureCardModel & FailureCardExtras) | undefined;
  readonly onSnapshotRetry?: (() => void) | undefined;
  readonly snapshotRetrying?: boolean | undefined;
  readonly readFailure?: string | null | undefined;
  readonly readFailureSource?: 'versions' | 'market' | null | undefined;
  readonly manifestProblem?: { readonly kind: 'timeout' | 'error'; readonly message: string } | null | undefined;
  readonly pluginsFailure?: string | null | undefined;
  readonly act: MarketAct;
  readonly onConfirming: (id: string | null) => void;
  readonly setDefault: (id: string, next: boolean) => Promise<void>;
  readonly boardBusy: boolean;
  readonly checks: Readonly<Record<VersionsPart, ReactNode>>;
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
  readonly detailDepsUnknown?: boolean | undefined;
  readonly confirming: string | null;
  readonly confirmingRow: MarketRow | undefined;
  readonly rowById: ReadonlyMap<string, MarketRow>;
  readonly settled: boolean;
  readonly nothing: boolean;
  readonly capabilityFailed?: boolean | undefined;
  readonly capabilityDetail?: string | undefined;
  readonly onBack: () => void;
  readonly onBuildModule?: (() => void) | undefined;
}
