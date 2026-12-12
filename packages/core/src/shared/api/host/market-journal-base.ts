import { now } from '@dsh-workbench/shared/host';
import type {
  ActivityEntry,
  MarketJournalSnapshot,
  MarketSnapshot,
  MarketSnapshotFacts,
  JournalTrace,
  ProgressReport,
  ReadEntry,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { KEEP_MAX, KEEP_MS, TERMINAL_STATUSES, isWorkbenchActivity } from './market-journal-kit';
import type { PersistedJournal } from './market-journal-kit';
import { backfillEntry } from './market-journal-backfill';

export type JournalBumpReason = 'structural' | 'progress';

function stripProgress<T extends { readonly progress?: ProgressReport }>(entry: T): T {
  if (entry.progress === undefined) return entry;
  const { progress: _progress, ...rest } = entry;
  return rest as T;
}

function shownActivity(activity: readonly ActivityEntry[]): readonly ActivityEntry[] {
  return activity.map((entry) => (TERMINAL_STATUSES.has(entry.status) ? stripProgress(entry) : entry));
}

function shownReads(reads: readonly ReadEntry[]): readonly ReadEntry[] {
  return reads.map((read) => (read.status === 'running' || read.purpose === 'check' ? read : stripProgress(read)));
}

function maybeOf<T>(key: string, value: T | undefined): Record<string, T> {
  return value === undefined ? {} : { [key]: value };
}

export abstract class MarketJournalBase {
  protected revision = 0;
  protected epoch = 'e0';
  protected activity: ActivityEntry[] = [];
  protected reads: ReadEntry[] = [];
  private progressTraces: JournalTrace[] = [];
  protected restart: RestartRequired[] = [];
  protected unreadable: string | undefined;
  private readonly listeners = new Set<(reason: JournalBumpReason) => void>();

  markUnreadable(reason: string): void {
    this.unreadable = reason;
    this.bump();
  }

  clearUnreadable(): void {
    if (this.unreadable === undefined) return;
    this.unreadable = undefined;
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
    return { ...this.journalSnapshot(serverNow), facts };
  }

  journalSnapshot(serverNow = now(), includeTrace = false): MarketJournalSnapshot {
    return {
      revision: this.revision,
      epoch: this.epoch,
      serverNow,
      activity: shownActivity(this.activity),
      reads: shownReads(this.reads),
      restartRequired: this.restart,
      ...(includeTrace && this.progressTraces.length > 0
        ? { progressTrace: this.progressTraces.slice(-50) }
        : {}),
      ...(this.unreadable === undefined ? {} : { journalError: this.unreadable }),
    };
  }

  protected recordTrace(trace: JournalTrace): void {
    this.progressTraces = [...this.progressTraces, trace].slice(-200);
  }

  activityProgress(requestId: string, progress: ProgressReport): void {
    const entry = this.activity.find((one) => one.requestId === requestId);
    if (entry === undefined || TERMINAL_STATUSES.has(entry.status)) return;
    const previous = [...this.progressTraces].reverse().find((one) => one.requestId === requestId);
    const reset =
      previous !== undefined && previous.done !== undefined && progress.done < previous.done;
    this.recordTrace({
      type: 'progress',
      requestId,
      target: entry.target,
      kind: entry.kind,
      ...maybeOf('planId', progress.planId),
      done: progress.done,
      total: progress.total,
      ...maybeOf('stage', progress.stage),
      ...maybeOf('action', progress.action),
      ...maybeOf('source', progress.source),
      ...maybeOf('site', progress.site),
      ...(progress.retryReason === undefined ? {} : { retryReason: progress.retryReason }),
      ...(progress.retryDetail === undefined ? {} : { retryDetail: progress.retryDetail }),
      ...(progress.retryCommand === undefined ? {} : { retryCommand: progress.retryCommand }),
      at: progress.at,
      reset,
    });
    this.activity = this.activity.map((one) => (one.requestId === requestId ? { ...one, progress } : one));
    this.bump('progress');
  }

  readProgress(readId: string, progress: ProgressReport): void {
    const read = this.reads.find((one) => one.readId === readId);
    if (read === undefined || read.status !== 'running') return;
    this.reads = this.reads.map((one) => (one.readId === readId ? { ...one, progress } : one));
    this.bump('progress');
  }

  subscribe(listener: (reason: JournalBumpReason) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  serialize(): string {
    const value: PersistedJournal = {
      revision: this.revision,
      epoch: this.epoch,
      activity: shownActivity(this.activity),
      reads: shownReads(this.reads),
      restartRequired: this.restart,
    };
    return JSON.stringify(value);
  }

  restore(text: string): void {
    const value = JSON.parse(text) as Partial<PersistedJournal>;
    this.revision = typeof value.revision === 'number' ? value.revision : 0;
    this.epoch = typeof value.epoch === 'string' ? value.epoch : 'e0';
    this.activity = (Array.isArray(value.activity) ? value.activity : []).map((entry) => {
      const backfilled = backfillEntry(entry);
      return isWorkbenchActivity(backfilled) && backfilled.status === 'interrupted'
        ? { ...backfilled, status: 'awaiting-landing' }
        : backfilled;
    });
    this.reads = Array.isArray(value.reads) ? value.reads : [];
    this.restart = Array.isArray(value.restartRequired) ? value.restartRequired : [];
    this.prune();
    this.bump();
  }

  protected patchActivity(
    requestId: string,
    patch: (entry: ActivityEntry) => ActivityEntry,
  ): void {
    this.activity = this.activity.map((entry) => (entry.requestId === requestId ? patch(entry) : entry));
    this.bump();
  }

  protected bump(reason: JournalBumpReason = 'structural'): void {
    this.revision += 1;
    for (const listener of [...this.listeners]) listener(reason);
  }
}
