import { randomUUID } from 'node:crypto';
import { now } from '@dsh-workbench/shared/host';
import type {
  ActivityEntry,
  MarketSnapshot,
  MarketSnapshotFacts,
  ReadEntry,
  ReadReason,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  KEEP_MAX,
  KEEP_MS,
  TERMINAL_STATUSES,
  WORKING_MAX_AGE_MS,
  definedOf,
  delayOf,
  exhaustedOf,
  restartKindOf,
} from './market-journal-kit';
import type { JournalReadStart, JournalStart, LandingRead, PersistedJournal } from './market-journal-kit';

export {
  LANDING_BACKOFF_MS,
  LANDING_MAX_ATTEMPTS,
  LANDING_MAX_AGE_MS,
  WORKING_MAX_AGE_MS,
  journalIntentOf,
  restartKindOf,
} from './market-journal-kit';
export type {
  JournalIntent,
  JournalReadStart,
  JournalStart,
  LandingRead,
  PersistedJournal,
} from './market-journal-kit';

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
      if (entry.status === 'working') {
        wait = Math.min(wait, Math.max(0, entry.startedAt + WORKING_MAX_AGE_MS - at));
        continue;
      }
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

  retryLandingReads(reads: readonly LandingRead[], at = now()): void {
    if (reads.length === 0) return;
    const wanted = new Set(reads.map((read) => read.readId));
    this.reads = this.reads.map((read) =>
      read.status === 'running' && wanted.has(read.readId)
        ? ({ ...read, status: 'completed', outcome: 'unchecked', concludedAt: at } as ReadEntry)
        : read,
    );
    this.bump();
  }

  exhaust(at = now()): void {
    const stalled = this.activity.filter(
      (entry) => entry.status === 'working' && at - entry.startedAt >= WORKING_MAX_AGE_MS,
    );
    if (stalled.length > 0) {
      const ids = new Set(stalled.map((entry) => entry.requestId));
      this.activity = this.activity.map((entry) =>
        ids.has(entry.requestId) && entry.status === 'working'
          ? { ...entry, status: 'interrupted', failure: 'no-response', reason: 'timeout' }
          : entry,
      );
      this.bump();
    }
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