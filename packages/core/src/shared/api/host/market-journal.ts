import { randomUUID } from 'node:crypto';
import { now } from '@dsh-workbench/shared/host';
import type {
  ActivityEntry,
  ActivityKind,
  LandingKind,
  MarketSnapshot,
  MarketSnapshotFacts,
  ReadEntry,
  ReadReason,
  ReadScope,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';

export const LANDING_BACKOFF_MS = [800, 2000, 5000, 10000, 30000, 60000] as const;
export const LANDING_MAX_ATTEMPTS = 20;
export const LANDING_MAX_AGE_MS = 600_000;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const KEEP_MAX = 200;

export interface JournalStart {
  readonly requestId: string;
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
  readonly startedAt?: number;
  readonly status?: 'queued' | 'working';
  readonly version?: string;
}

export interface JournalIntent {
  readonly target: string;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
  readonly label?: string;
}

function targetOf(request: { readonly unit?: string; readonly id?: string; readonly spec?: string; readonly name?: string }): string {
  if (request.unit !== undefined && request.unit !== '') return `unit:${request.unit}`;
  if (request.id !== undefined && request.id !== '') return `shared:lib:${request.id}`;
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
      ? `shared:lib:${request.id ?? ''}`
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

interface PersistedJournal {
  readonly revision: number;
  readonly epoch: string;
  readonly activity: readonly ActivityEntry[];
  readonly reads: readonly ReadEntry[];
  readonly restartRequired: readonly RestartRequired[];
}

const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'overridden', 'unconfirmed']);

function definedOf<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}

function exhaustedOf(entry: ActivityEntry, at: number): boolean {
  const attempts = entry.landingAttempts ?? 0;
  return attempts >= LANDING_MAX_ATTEMPTS || at - entry.startedAt >= LANDING_MAX_AGE_MS;
}

function delayOf(entry: ActivityEntry, at: number): number {
  const attempts = entry.landingAttempts ?? 0;
  const backoff = LANDING_BACKOFF_MS[Math.min(attempts, LANDING_BACKOFF_MS.length - 1)];
  return Math.max(0, (entry.lastLandingAt ?? entry.startedAt) + backoff - at);
}

export class MarketJournal {
  private revision = 0;
  private epoch = 'e0';
  private activity: ActivityEntry[] = [];
  private reads: ReadEntry[] = [];
  private restart: RestartRequired[] = [];
  private unreadable: string | undefined;
  private readonly listeners = new Set<() => void>();

  begin(input: JournalStart): void {
    const at = input.startedAt ?? now();
    this.activity = [
      ...this.activity,
      {
        requestId: input.requestId,
        target: input.target,
        kind: input.kind,
        status: input.status ?? 'working',
        landing: input.landing,
        startedAt: at,
        ...definedOf('label', input.label),
        ...definedOf('version', input.version),
      },
    ];
    this.bump();
  }

  landing(requestId: string, version?: string, beforeVersion?: string): void {
    this.patchActivity(requestId, (entry) => ({
      ...entry,
      status: 'awaiting-landing',
      ...definedOf('version', version),
      ...definedOf('beforeVersion', beforeVersion),
    }));
  }

  rekey(requestId: string, target: string): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, target }));
  }

  landed(requestId: string, result: 'installed' | 'removed'): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, status: 'succeeded', result }));
    const entry = this.activity.find((one) => one.requestId === requestId);
    if (entry !== undefined) this.restart = this.restart.filter((record) => record.target !== entry.target);
  }

  fail(requestId: string, failure?: string, reason?: ReadReason): void {
    this.activity = this.activity.map((entry) =>
      entry.requestId === requestId
        ? {
            ...entry,
            status: 'failed',
            ...(failure === undefined ? {} : { failure }),
            ...(reason === undefined ? {} : { reason }),
          }
        : entry,
    );
    this.bump();
  }

  cancel(requestId: string): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, status: 'cancelled' }));
  }

  readStart(input: JournalReadStart): void {
    this.reads = [
      ...this.reads,
      {
        readId: input.readId,
        ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
        purpose: input.purpose,
        scope: input.scope,
        status: 'running',
        startedAt: input.startedAt ?? now(),
      } as ReadEntry,
    ];
    this.bump();
  }

  activityOf(requestId: string): ActivityEntry | undefined {
    return this.activity.find((entry) => entry.requestId === requestId);
  }

  landingWaitMs(at = now(), canVerify = true): number {
    const running = this.runningLandingTargets();
    let wait = Number.POSITIVE_INFINITY;
    for (const entry of this.activity) {
      if (entry.status !== 'awaiting-landing' || running.has(entry.target)) continue;
      if (exhaustedOf(entry, at)) return 0;
      wait = Math.min(wait, delayOf(entry, at));
    }
    if (canVerify && this.restart.some((record) => record.state === 'confirming')) return Math.min(wait, 800);
    if (this.activity.some((entry) => entry.status === 'interrupted')) return Math.min(wait, 800);
    return wait;
  }

  beginLandingReads(at = now()): readonly LandingRead[] {
    const running = this.runningLandingTargets();
    const opened: LandingRead[] = [];
    const touched = new Map<string, ActivityEntry>();
    for (const activity of this.activity) {
      if (activity.status !== 'awaiting-landing' || running.has(activity.target)) continue;
      if (exhaustedOf(activity, at) || delayOf(activity, at) > 0) continue;
      const readId = randomUUID();
      this.reads.push({
        readId,
        requestId: activity.requestId,
        purpose: 'landing',
        scope: { mode: 'targets', targets: [activity.target] },
        status: 'running',
        startedAt: at,
      });
      touched.set(activity.requestId, {
        ...activity,
        landingAttempts: (activity.landingAttempts ?? 0) + 1,
        lastLandingAt: at,
      });
      opened.push({ readId, target: activity.target, requestId: activity.requestId });
    }
    if (opened.length === 0) return opened;
    this.activity = this.activity.map((entry) => touched.get(entry.requestId) ?? entry);
    this.bump();
    return opened;
  }

  completeLandingReads(
    reads: readonly LandingRead[],
    landed: (entry: ActivityEntry) => boolean,
    at = now(),
  ): void {
    if (reads.length === 0) return;
    const byRead = new Map(reads.map((read) => [read.readId, read]));
    const byRequest = new Map(this.activity.map((entry) => [entry.requestId, entry]));
    const results = new Map<string, 'installed' | 'removed'>();
    this.reads = this.reads.map((read) => {
      const hit = byRead.get(read.readId);
      if (hit === undefined || read.status !== 'running') return read;
      const entry = byRequest.get(hit.requestId);
      const ok = entry !== undefined && landed(entry);
      if (ok && entry !== undefined) results.set(entry.requestId, entry.kind === 'removing' ? 'removed' : 'installed');
      return { ...read, status: 'completed', outcome: ok ? 'landed' : 'not-landed', concludedAt: at } as ReadEntry;
    });
    this.activity = this.activity.map((entry) => {
      const result = results.get(entry.requestId);
      return result !== undefined && entry.status === 'awaiting-landing'
        ? { ...entry, status: 'succeeded', result }
        : entry;
    });
    this.bump();
  }

  failLandingReads(reads: readonly LandingRead[], reason: ReadReason, at = now()): void {
    if (reads.length === 0) return;
    const wanted = new Set(reads.map((read) => read.readId));
    const requests = new Set(reads.map((read) => read.requestId));
    this.reads = this.reads.map((read) =>
      read.status === 'running' && wanted.has(read.readId)
        ? ({ ...read, status: 'failed', reason, concludedAt: at } as ReadEntry)
        : read,
    );
    this.activity = this.activity.map((entry) =>
      requests.has(entry.requestId) && entry.status === 'awaiting-landing'
        ? { ...entry, status: 'failed', failure: reason, reason }
        : entry,
    );
    this.bump();
  }

  exhaust(at = now()): void {
    const hits = this.activity.filter((entry) => entry.status === 'awaiting-landing' && exhaustedOf(entry, at));
    if (hits.length === 0) return;
    const requests = new Set(hits.map((entry) => entry.requestId));
    this.reads = this.reads.map((read) =>
      read.status === 'running' && read.purpose === 'landing' && read.requestId !== undefined && requests.has(read.requestId)
        ? ({ ...read, status: 'completed', outcome: 'unchecked', concludedAt: at } as ReadEntry)
        : read,
    );
    this.activity = this.activity.map((entry) =>
      requests.has(entry.requestId)
        ? { ...entry, status: 'unconfirmed', failure: 'confirmation-exhausted', reason: 'unknown' }
        : entry,
    );
    this.bump();
  }

  confirmTarget(target: string, installed: boolean): void {
    const entry = [...this.activity]
      .reverse()
      .find((one) => one.target === target && (one.status === 'awaiting-landing' || one.status === 'interrupted'));
    if (entry === undefined) {
      this.clearRestart(target);
      return;
    }
    const removing = entry.kind === 'removing';
    const hit = removing ? !installed : installed;
    if (hit) {
      this.landed(entry.requestId, removing ? 'removed' : 'installed');
      return;
    }
    this.fail(entry.requestId, 'not-installed');
    this.restart = this.restart.map((record) =>
      record.target === target ? { ...record, state: 'pending' } : record,
    );
  }

  unconfirm(target: string): void {
    const entry = [...this.activity]
      .reverse()
      .find((one) => one.target === target && (one.status === 'awaiting-landing' || one.status === 'interrupted'));
    if (entry === undefined) return;
    this.activity = this.activity.map((one) =>
      one.requestId === entry.requestId ? { ...one, status: 'unconfirmed', reason: 'unknown' } : one,
    );
    this.restart = this.restart.map((record) =>
      record.target === target ? { ...record, state: 'pending' } : record,
    );
    this.bump();
  }

  timeoutRunning(targets: readonly string[] = []): void {
    const wanted = new Set(targets);
    const hit = (read: ReadEntry): boolean => {
      if (wanted.size === 0) return true;
      return read.scope.mode === 'all' || read.scope.targets.some((target) => wanted.has(target));
    };
    this.reads = this.reads.map((read) =>
      read.status === 'running' && hit(read) ? ({ ...read, status: 'failed', reason: 'timeout' } as ReadEntry) : read,
    );
    this.bump();
  }

  readComplete(
    readId: string,
    outcome: 'concluded' | 'landed' | 'not-landed' | 'confirmed' | 'not-installed' | 'unchecked',
    at = now(),
  ): void {
    this.reads = this.reads.map((read) =>
      read.readId === readId && read.status === 'running'
        ? ({ ...read, status: 'completed', outcome, concludedAt: at } as ReadEntry)
        : read,
    );
    this.bump();
  }

  readFailed(readId: string, reason: ReadReason): void {
    this.reads = this.reads.map((read) =>
      read.readId === readId && (read.status === 'running' || read.status === 'completed')
        ? ({ ...read, status: 'failed', reason } as ReadEntry)
        : read,
    );
    this.bump();
  }

  interrupt(): void {
    this.epoch = `e${Number(this.epoch.slice(1)) + 1}`;
    const adding: RestartRequired[] = [];
    for (const entry of this.activity) {
      if (entry.status !== 'awaiting-landing' || entry.kind === 'removing' || entry.target === 'workbench:self') continue;
      if (this.restart.some((record) => record.target === entry.target)) continue;
      if (adding.some((record) => record.target === entry.target)) continue;
      adding.push({
        target: entry.target,
        kind: restartKindOf(entry.target),
        state: 'confirming',
        since: entry.startedAt,
        requestId: entry.requestId,
        reason: 'interrupted',
        ...(entry.version === undefined ? {} : { version: entry.version }),
        ...(entry.beforeVersion === undefined ? {} : { beforeVersion: entry.beforeVersion }),
      });
    }
    this.restart = [...this.restart, ...adding].map((record) =>
      record.state === 'pending' ? { ...record, state: 'confirming' } : record,
    );
    this.activity = this.activity.map((entry) =>
      entry.status === 'working' || entry.status === 'awaiting-landing'
        ? { ...entry, status: 'interrupted' }
        : entry,
    );
    this.reads = this.reads.map((read) =>
      read.status === 'running' ? { ...read, status: 'interrupted' } : read,
    );
    this.bump();
  }

  restartRequired(input: {
    readonly target: string;
    readonly kind: 'module' | 'plugin' | 'shared';
    readonly requestId: string;
    readonly reason: 'applied' | 'interrupted' | 'unknown';
    readonly version?: string;
    readonly beforeVersion?: string;
    readonly since?: number;
  }): void {
    if (this.restart.some((record) => record.target === input.target)) return;
    this.restart = [
      ...this.restart,
      {
        target: input.target,
        kind: input.kind,
        state: 'pending',
        requestId: input.requestId,
        reason: input.reason,
        since: input.since ?? now(),
        ...definedOf('version', input.version),
        ...definedOf('beforeVersion', input.beforeVersion),
      },
    ];
    this.bump();
  }

  clearRestart(target: string): void {
    this.restart = this.restart.filter((record) => record.target !== target);
    this.bump();
  }

  markUnreadable(reason: string): void {
    this.unreadable = reason;
    this.bump();
  }

  prune(at = now()): void {
    const keepTerminal = new Set(
      this.activity
        .filter((entry) => TERMINAL_STATUSES.has(entry.status) && at - entry.startedAt < KEEP_MS)
        .slice(-KEEP_MAX)
        .map((entry) => entry.requestId),
    );
    this.activity = this.activity.filter(
      (entry) => !TERMINAL_STATUSES.has(entry.status) || keepTerminal.has(entry.requestId),
    );
    const aged = this.reads.filter((read) => {
      if (read.status === 'running') return true;
      const at0 = read.concludedAt ?? read.startedAt;
      return at - at0 < KEEP_MS;
    });
    this.reads = aged.slice(-KEEP_MAX);
  }

  snapshot(facts: MarketSnapshotFacts, serverNow = now()): MarketSnapshot {
    return {
      revision: this.revision,
      epoch: this.epoch,
      serverNow,
      facts,
      activity: this.activity,
      reads: this.reads,
      restartRequired: this.restart,
      ...(this.unreadable === undefined ? {} : { journalError: this.unreadable }),
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  serialize(): string {
    const value: PersistedJournal = {
      revision: this.revision,
      epoch: this.epoch,
      activity: this.activity,
      reads: this.reads,
      restartRequired: this.restart,
    };
    return JSON.stringify(value);
  }

  restore(text: string): void {
    const value = JSON.parse(text) as Partial<PersistedJournal>;
    this.revision = typeof value.revision === 'number' ? value.revision : 0;
    this.epoch = typeof value.epoch === 'string' ? value.epoch : 'e0';
    this.activity = Array.isArray(value.activity) ? value.activity : [];
    this.reads = Array.isArray(value.reads) ? value.reads : [];
    this.restart = Array.isArray(value.restartRequired) ? value.restartRequired : [];
    this.prune();
    this.bump();
  }

  private runningLandingTargets(): ReadonlySet<string> {
    return new Set(
      this.reads
        .filter((read) => read.purpose === 'landing' && read.status === 'running')
        .flatMap((read) => (read.scope.mode === 'targets' ? read.scope.targets : [])),
    );
  }

  private patchActivity(
    requestId: string,
    patch: (entry: ActivityEntry) => ActivityEntry,
  ): void {
    this.activity = this.activity.map((entry) => (entry.requestId === requestId ? patch(entry) : entry));
    this.bump();
  }

  private bump(): void {
    this.revision += 1;
    for (const listener of [...this.listeners]) listener();
  }
}

export function emptyMarketFacts(): MarketSnapshotFacts {
  return {
    installed: [],
    versions: [],
    plugins: [],
    workbenchVersion: null,
    selfUpdate: null,
    capabilities: null,
  };
}
