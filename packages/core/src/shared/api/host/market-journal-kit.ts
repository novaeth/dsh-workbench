import type {
  ActivityEntry,
  ActivityKind,
  LandingKind,
  MarketActionVerb,
  ReadEntry,
  ReadScope,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';

export const LANDING_BACKOFF_MS = [800, 2000, 5000, 10000, 30000, 60000] as const;
export const LANDING_MAX_ATTEMPTS = 20;
export const LANDING_MAX_AGE_MS = 600_000;
export const WORKING_MAX_AGE_MS = 600_000;
export const WORKBENCH_POLL_MS = 60_000;
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const KEEP_MAX = 200;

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

function sharedTargetOf(id: string): string {
  return id.startsWith('lib:') ? `shared:${id}` : `shared:lib:${id}`;
}

function targetOf(request: { readonly unit?: string; readonly id?: string; readonly spec?: string; readonly name?: string }): string {
  if (request.unit !== undefined && request.unit !== '') return `unit:${request.unit}`;
  if (request.id !== undefined && request.id !== '') return sharedTargetOf(request.id);
  if (request.spec !== undefined && request.spec !== '') return `spec:${request.spec}`;
  if (request.name !== undefined && request.name !== '') return `plugin:${request.name}`;
  return 'workbench:self';
}

export function journalIntentOf(request: {
  readonly action: string;
  readonly unit?: string;
  readonly id?: string;
  readonly spec?: string;
  readonly name?: string;
  readonly requestId?: string;
}): JournalIntent | null {
  if (request.action === 'cancel-install') return null;
  const target = request.action === 'update-workbench' || request.action === 'migrate-workbench'
    ? 'workbench:self'
    : request.action === 'update-dependency'
      ? sharedTargetOf(request.id ?? '')
      : targetOf(request);
  if (request.action === 'install-bundle') return { target, kind: 'installing', landing: 'roster' };
  if (request.action === 'install-version') return { target, kind: 'installing', landing: 'version' };
  if (request.action === 'update-bundle' || request.action === 'update' || request.action === 'update-plugin' || request.action === 'update-workbench') {
    return { target, kind: 'updating', landing: request.action === 'update-plugin' ? 'plugin' : request.action === 'update-workbench' ? 'workbench' : 'version' };
  }
  if (request.action === 'update-dependency') return { target, kind: 'updating-deps', landing: 'dependency' };
  if (request.action === 'uninstall' || request.action === 'remove-bundle' || request.action === 'uninstall-plugin') {
    return { target, kind: 'removing', landing: request.action === 'uninstall-plugin' ? 'plugin' : 'removal' };
  }
  if (request.action === 'migrate-workbench') return { target, kind: 'migrating', landing: 'migration' };
  if (request.action === 'dismiss-followup') return { target, kind: 'dismissing', landing: 'none' };
  return { target, kind: 'installing', landing: 'roster' };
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
  readonly purpose: 'global' | 'landing' | 'verification';
  readonly scope: ReadScope;
  readonly startedAt?: number;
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

export function exhaustedOf(entry: ActivityEntry, at: number): boolean {
  if (isWorkbenchActivity(entry)) return false;
  const attempts = entry.landingAttempts ?? 0;
  return attempts >= LANDING_MAX_ATTEMPTS || at - entry.startedAt >= LANDING_MAX_AGE_MS;
}

export function delayOf(entry: ActivityEntry, at: number): number {
  if (isWorkbenchActivity(entry)) {
    return Math.max(0, (entry.lastLandingAt ?? entry.startedAt) + WORKBENCH_POLL_MS - at);
  }
  const attempts = entry.landingAttempts ?? 0;
  const backoff = LANDING_BACKOFF_MS[Math.min(attempts, LANDING_BACKOFF_MS.length - 1)];
  return Math.max(0, (entry.lastLandingAt ?? entry.startedAt) + backoff - at);
}
