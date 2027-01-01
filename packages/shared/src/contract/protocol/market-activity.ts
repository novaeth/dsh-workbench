import type { CapabilityPayload } from '../workbench-contract';
import type {
  BundleApplication,
  BundleInstalledPlugin,
  BundleSupplyState,
  ModuleVersion,
  WorkbenchSelfUpdate,
  WorkbenchVersion,
} from './bundle-install';
import type { MarketInstalledModule } from './market-index';

export const MARKET_SNAPSHOT_ROUTE = 'panels/market/snapshot';

export const MARKET_JOURNAL_ROUTE = 'panels/market/journal';

export const MARKET_ACTION_ROUTE = 'panels/market/action';

export const WORKBENCH_SELF_TARGET = 'workbench:self';

export function isWorkbenchTarget(target: string): boolean {
  return target === WORKBENCH_SELF_TARGET;
}



export type MarketTargetId = string;

export type ActivityKind =
  | 'installing'
  | 'installing-deps'
  | 'updating'
  | 'updating-deps'
  | 'removing'
  | 'migrating'
  | 'dismissing';

export type ActivityStatus =
  | 'queued'
  | 'working'
  | 'awaiting-landing'
  | 'interrupted'
  | 'unconfirmed'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'overridden';

export const TERMINAL_STATUSES: ReadonlySet<ActivityStatus> = new Set([
  'succeeded',
  'failed',
  'cancelled',
  'overridden',
  'unconfirmed',
]);

export type LandingKind =
  | 'roster'
  | 'version'
  | 'dependency'
  | 'plugin'
  | 'shared'
  | 'removal'
  | 'workbench'
  | 'migration'
  | 'capability'
  | 'none';

export type ReadReason = 'timeout' | 'probe-error' | 'transport' | 'unknown';

export type MarketActionVerb =
  | 'install'
  | 'install-deps'
  | 'update'
  | 'update-version'
  | 'update-deps'
  | 'reinstall'
  | 'remove'
  | 'update-workbench'
  | 'migrate-workbench'
  | 'dismiss-followup';

export type ActivityApplication = Extract<BundleApplication, 'applied' | 'restart-required'>;

export type ActivityFailureCode =
  | 'write-failed'
  | 'read-failed'
  | 'confirmation-failed'
  | 'restored'
  | 'overridden'
  | 'workbench-missing'
  | 'workbench-timeout';

export interface ActivitySupply {
  readonly state: BundleSupplyState;
  readonly reason?: string;
}

export type ActivityKept =
  | { readonly kind: 'held' }
  | { readonly kind: 'claimed'; readonly by: readonly string[] }
  | { readonly kind: 'unsure'; readonly unreadable: readonly string[] }
  | { readonly kind: 'unnamed' };

export type ActivityOutcome =
  | {
      readonly kind: 'module';
      readonly unit: string;
      readonly pkg?: string;
      readonly version?: string;
      readonly state: 'installed' | 'updated' | 'reinstalled' | 'removed';
      readonly application?: ActivityApplication;
      readonly supply?: ActivitySupply;
      readonly keptFor?: readonly string[];
    }
  | {
      readonly kind: 'dependency';
      readonly id: string;
      readonly name?: string;
      readonly state: 'installed' | 'updated';
      readonly version?: string;
    }
  | {
      readonly kind: 'plugin';
      readonly pkg: string;
      readonly name?: string;
      readonly state: 'installed' | 'updated' | 'removed' | 'kept';
      readonly application?: ActivityApplication;
      readonly kept?: ActivityKept;
    }
  | {
      readonly kind: 'package';
      readonly pkg: string;
      readonly state: 'installed' | 'removed';
    }
  | {
      readonly kind: 'workbench';
      readonly state: 'ok' | 'pending-restart';
      readonly version?: string;
    }
  | { readonly kind: 'migrate'; readonly added?: number; readonly files?: number }
  | { readonly kind: 'dismiss' };

export type ReadScope =
  | { readonly mode: 'all' }
  | { readonly mode: 'targets'; readonly targets: readonly MarketTargetId[] };

export type ProgressStage =
  | 'prepare'
  | 'download'
  | 'verify'
  | 'extract'
  | 'link'
  | 'register'
  | 'execute'
  | 'check'
  | 'landing'
  | 'settle'
  | 'remove';

export type ProgressAction =
  | 'install-deps'
  | 'remove-deps'
  | 'sync-deps'
  | 'install-plugin'
  | 'remove-plugin'
  | 'prepare-dir'
  | 'link'
  | 'copy'
  | 'remove-file';

import type { ProgressCategory } from './progress-category.js';

export type { ProgressCategory } from './progress-category.js';

export interface ProgressReport {
  readonly kind: 'steps' | 'targets';
  readonly done: number;
  readonly total: number;
  readonly stage?: ProgressStage;
  readonly part?: 'modules' | 'plugins';
  readonly category?: ProgressCategory;
  readonly action?: ProgressAction;
  readonly planId?: string;
  readonly source?: string;
  readonly site?: string;
  readonly retryReason?: string;
  readonly retryDetail?: string;
  readonly retryCommand?: string;
  readonly at: number;
}

export type ProgressStep = Omit<ProgressReport, 'kind' | 'at' | 'site' | 'part' | 'stage'> & {
  readonly stage: ProgressStage;
};

interface ReadBase {
  readonly readId: string;
  readonly requestId?: string;
  readonly startedAt: number;
  readonly concludedAt?: number;
  readonly progress?: ProgressReport;
}

type ReadRunning<P extends string> = ReadBase & {
  readonly purpose: P;
  readonly scope: ReadScope;
  readonly status: 'running';
};

type ReadCompleted<P extends string, O extends string> = ReadBase & {
  readonly purpose: P;
  readonly scope: ReadScope;
  readonly status: 'completed';
  readonly outcome: O;
};

type ReadFailed = ReadBase & {
  readonly purpose: 'global' | 'landing' | 'verification' | 'check';
  readonly scope: ReadScope;
  readonly status: 'failed';
  readonly reason: ReadReason;
};

type ReadInterrupted = ReadBase & {
  readonly purpose: 'global' | 'landing' | 'verification' | 'check';
  readonly scope: ReadScope;
  readonly status: 'interrupted';
};

export type ReadEntry =
  | ReadRunning<'global'>
  | ReadCompleted<'global', 'concluded' | 'unchecked'>
  | ReadRunning<'landing'>
  | ReadCompleted<'landing', 'landed' | 'not-landed' | 'unchecked'>
  | ReadRunning<'verification'>
  | ReadCompleted<'verification', 'confirmed' | 'not-installed' | 'unchecked'>
  | ReadRunning<'check'>
  | ReadCompleted<'check', 'concluded' | 'unchecked'>
  | ReadFailed
  | ReadInterrupted;

export interface ActivityEntry {
  readonly requestId: string;
  readonly target: MarketTargetId;
  readonly kind: ActivityKind;
  readonly variant?: 'command' | 'version';
  readonly status: ActivityStatus;
  readonly landing: LandingKind;
  readonly label?: string;
  readonly origin?: string;
  readonly startedAt: number;
  readonly landingAttempts?: number;
  readonly lastLandingAt?: number;
  readonly landingStartedAt?: number;
  readonly version?: string;
  readonly beforeVersion?: string;
  readonly failure?: string;
  readonly failureCommand?: string;
  readonly failureExitCode?: number | null;
  readonly failureOutput?: string;
  readonly reason?: ReadReason;
  readonly selfUpdate?: boolean;
  readonly selfUpdateAt?: number;
  readonly result?: 'installed' | 'removed';
  readonly verb?: MarketActionVerb;
  readonly outcome?: ActivityOutcome;
  readonly failureCode?: ActivityFailureCode;
  readonly restored?: string;
  readonly progress?: ProgressReport;
}

export interface RestartRequired {
  readonly target: MarketTargetId;
  readonly kind: 'module' | 'plugin' | 'shared';
  readonly state: 'pending' | 'confirming';
  readonly version?: string;
  readonly beforeVersion?: string;
  readonly since: number;
  readonly requestId: string;
  readonly reason: 'applied' | 'interrupted' | 'unknown';
}

export interface MarketSnapshotPlugin extends BundleInstalledPlugin {
  readonly installed?: string;
  readonly latest?: string;
  readonly local?: boolean;
  readonly broken?: boolean;
  readonly runtimeProblem?: {
    readonly label: string;
    readonly need: string;
    readonly have: string;
  };
}

export interface MarketSnapshotFacts {
  readonly installed: readonly MarketInstalledModule[];
  readonly versions: readonly ModuleVersion[];
  readonly plugins: readonly MarketSnapshotPlugin[];
  readonly workbenchVersion: WorkbenchVersion | null;
  readonly selfUpdate: WorkbenchSelfUpdate | null;
  readonly capabilities: Readonly<Record<string, CapabilityPayload>> | null;
}

export type JournalTraceType = 'begin' | 'progress' | 'landing' | 'terminal';

export interface JournalTrace {
  readonly type: JournalTraceType;
  readonly requestId: string;
  readonly at: number;
  readonly target?: string;
  readonly kind?: ActivityKind;
  readonly planId?: string;
  readonly done?: number;
  readonly total?: number;
  readonly stage?: ProgressStage;
  readonly action?: ProgressAction;
  readonly source?: string;
  readonly site?: string;
  readonly retryReason?: string;
  readonly retryDetail?: string;
  readonly retryCommand?: string;
  readonly reset?: boolean;
  readonly status?: string;
  readonly result?: string;
  readonly code?: string;
  readonly detail?: string;
}

export interface MarketSnapshot {
  readonly revision: number;
  readonly epoch: string;
  readonly serverNow: number;
  readonly facts: MarketSnapshotFacts;
  readonly activity: readonly ActivityEntry[];
  readonly reads: readonly ReadEntry[];
  readonly restartRequired: readonly RestartRequired[];
  readonly progressTrace?: readonly JournalTrace[];
  readonly journalError?: string;
}

export type MarketJournalSnapshot = Omit<MarketSnapshot, 'facts'>;

export type MarketViewSnapshot = MarketSnapshot;

export type MarketActionState = 'in-flight' | 'settled' | 'unknown';

export interface MarketActionPayload {
  readonly state: MarketActionState;
  readonly entry?: ActivityEntry;
}
