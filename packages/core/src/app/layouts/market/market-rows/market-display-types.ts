import type { ApiError } from '@dsh-workbench/shared';
import type {
  ActivityKind,
  ProgressReport,
  ReadScope,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { CheckProgress } from '../market-sections/market-check-progress';
import type { MarketProblems } from './market-read-problems';
import type { MarketSection } from '../market-sections/market-sections';
import type { PanelHint } from '../../panel-hint';
import type { MarketFailure, MarketRow } from './market-row-types';
import type { Pending } from './market-pending-rows';

export type MarketProgressPhase =
  | 'queued'
  | 'working'
  | 'awaiting-landing'
  | 'confirming'
  | 'interrupted'
  | 'checking';

export interface MarketProgress {
  readonly requestId: string;
  readonly kind: ActivityKind | 'checking';
  readonly phase: MarketProgressPhase;
  readonly slow: boolean;
  readonly step?: ProgressReport;
}

export type TerminalState =
  | 'restart-required'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'overridden'
  | 'unconfirmed'
  | 'unknown'
  | 'probe-timeout'
  | 'absent'
  | 'removed';

export type MarketNoticeReason = 'timeout' | 'network' | 'http';

interface MarketNoticeBase {
  readonly text: string | null;
  readonly action?: 'retry' | 'repair' | 'dismiss';
}

export type MarketNoticeView =
  | (MarketNoticeBase & { readonly kind: 'action' | 'journal-error' })
  | {
      readonly kind: 'snapshot-error';
      readonly reason: MarketNoticeReason;
      readonly error: ApiError;
      readonly action?: 'retry' | 'repair' | 'dismiss';
    };

export interface MarketDisplayState {
  readonly marketRows: readonly MarketRow[];
  readonly self: MarketRow | undefined;
  readonly installedList: readonly MarketRow[];
  readonly pluginList: readonly MarketRow[];
  readonly inProgress: readonly MarketRow[];
  readonly sections: readonly MarketSection[];
  readonly unitUsable: ReadonlyMap<string, boolean>;
  readonly progress: ReadonlyMap<string, MarketProgress>;
  readonly checkProgress: CheckProgress;
  readonly terminal: ReadonlyMap<string, TerminalState>;
  readonly terminalAt: ReadonlyMap<string, number>;
  readonly failures: readonly MarketFailure[];
  readonly notice: MarketNoticeView | null;
  readonly snapshotRetrying: boolean;
  readonly snapshotLoading?: boolean;
  readonly readFailure: string | null;
  readonly problems: MarketProblems;
  readonly depsUnknownOf: (id: string) => boolean;
  readonly badge: PanelHint | null;
  readonly readRequest: { readonly reason: 'f5'; readonly scope: ReadScope } | null;
  readonly revision: number;
  readonly epoch: string;
}

export interface ClientFacts {
  readonly clientSessionStartedAt: number;
  readonly pending?: Pending | null | undefined;
  readonly lastConclusions?: ReadonlySet<string>;
  readonly rowTargets?: ReadonlySet<string>;
  readonly snapshotError?: ApiError;
  readonly snapshotRetrying?: boolean;
  readonly snapshotLoading?: boolean;
  readonly checking?: boolean;
}
