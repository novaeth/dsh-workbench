import type {
  ActivityEntry,
  ActivityKind,
  LandingKind,
  MarketActionVerb,
  ProgressReport,
  ReadEntry,
  ReadScope,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';

export const LANDING_BACKOFF_MS = [800, 2000, 5000, 10000, 30000, 60000] as const;
export const LANDING_MAX_ATTEMPTS = 20;
export const LANDING_MAX_AGE_MS = 600_000;
export const WORKING_MAX_AGE_MS = 600_000;
export const WORKBENCH_POLL_MS = 1_500;
export const WORKBENCH_POLL_SLOW_MS = 60_000;
export const WORKBENCH_FAST_WINDOW_MS = 10 * 60_000;
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const KEEP_MAX = 200;
export const WORKING_STALL_FAILURE = 'no-response';

export interface JournalStart {
  readonly requestId: string;
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
  readonly origin?: string;
  readonly startedAt?: number;
  readonly status?: 'queued' | 'working';
  readonly version?: string;
  readonly verb?: MarketActionVerb;
}

export interface JournalIntent {
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
}

export function restartKindOf(target: string): 'module' | 'plugin' | 'shared' {
  if (target.startsWith('plugin:')) return 'plugin';
  if (target.startsWith('shared:')) return 'shared';
  return 'module';
}

export interface LandingRead {
  readonly readId: string;
  readonly target: string;
  readonly requestId: string;
}

export interface JournalReadStart {
  readonly readId: string;
  readonly requestId?: string;
  readonly purpose: 'global' | 'landing' | 'verification' | 'check';
  readonly scope: ReadScope;
  readonly startedAt?: number;
  readonly progress?: ProgressReport;
}

export interface PersistedJournal {
  readonly revision: number;
  readonly epoch: string;
  readonly activity: readonly ActivityEntry[];
  readonly reads: readonly ReadEntry[];
  readonly restartRequired: readonly RestartRequired[];
}

export const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'overridden', 'unconfirmed']);

export function definedOf<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}

export function isWorkbenchActivity(entry: ActivityEntry): boolean {
  return entry.target === 'workbench:self';
}

function landingBaseOf(entry: ActivityEntry): number {
  return entry.landingStartedAt ?? entry.startedAt;
}

export function exhaustedOf(entry: ActivityEntry, at: number): boolean {
  if (isWorkbenchActivity(entry)) return false;
  const attempts = entry.landingAttempts ?? 0;
  return attempts >= LANDING_MAX_ATTEMPTS || at - landingBaseOf(entry) >= LANDING_MAX_AGE_MS;
}

export function delayOf(entry: ActivityEntry, at: number): number {
  if (isWorkbenchActivity(entry)) {
    return Math.max(0, (entry.lastLandingAt ?? entry.startedAt) + workbenchWaitOf(entry, at) - at);
  }
  const attempts = entry.landingAttempts ?? 0;
  const backoff = LANDING_BACKOFF_MS[Math.min(attempts, LANDING_BACKOFF_MS.length - 1)];
  return Math.max(0, (entry.lastLandingAt ?? landingBaseOf(entry)) + backoff - at);
}

export function workbenchWaitOf(entry: ActivityEntry, at: number): number {
  const base = entry.selfUpdateAt ?? entry.startedAt;
  return at - base < WORKBENCH_FAST_WINDOW_MS ? WORKBENCH_POLL_MS : WORKBENCH_POLL_SLOW_MS;
}
