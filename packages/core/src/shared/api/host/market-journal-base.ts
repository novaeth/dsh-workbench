import { now } from '@dsh-workbench/shared/host';
import type {
  ActivityEntry,
  MarketSnapshot,
  MarketSnapshotFacts,
  ReadEntry,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { KEEP_MAX, KEEP_MS, TERMINAL_STATUSES, isWorkbenchActivity } from './market-journal-kit';
import type { PersistedJournal } from './market-journal-kit';
import { backfillEntry } from './market-journal-backfill';

export abstract class MarketJournalBase {
  protected revision = 0;
  protected epoch = 'e0';
  protected activity: ActivityEntry[] = [];
  protected reads: ReadEntry[] = [];
  protected restart: RestartRequired[] = [];
  protected unreadable: string | undefined;
  private readonly listeners = new Set<() => void>();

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

  protected bump(): void {
    this.revision += 1;
    for (const listener of [...this.listeners]) listener();
  }
}
