import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  ActivityEntry,
  ReadEntry,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { TERMINAL_STATUSES } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ActivityLedger, JournalBumpReason } from './market-journal-activity';
import { shownActivity } from './market-journal-activity';
import type { ReadTracker } from './market-journal-reads';
import { shownReads } from './market-journal-reads';
import type { RestartBook } from './market-journal-restart';
import type { MarketLandingBook } from './market-landing-book';

export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const KEEP_MAX = 200;

export interface PersistedJournal {
  readonly revision: number;
  readonly epoch: string;
  readonly activity: readonly ActivityEntry[];
  readonly reads: readonly ReadEntry[];
  readonly restartRequired: readonly RestartRequired[];
}

export interface JournalPersistenceDeps {
  readonly activity: ActivityLedger;
  readonly reads: ReadTracker;
  readonly restart: RestartBook;
  readonly landingBook: MarketLandingBook;
  bump(reason?: JournalBumpReason): void;
}

export interface JournalPersistence {
  revision(): number;
  epoch(): string;
  unreadable(): string | undefined;
  bumpRevision(): void;
  serialize(): string;
  restore(text: string): void;
  prune(at?: number): void;
  interrupt(): void;
  markUnreadable(reason: string): void;
  clearUnreadable(): void;
}

export function createJournalPersistence(deps: JournalPersistenceDeps): JournalPersistence {
  let revision = 0;
  let epoch = 'e0';
  let unreadable: string | undefined;

  function allReads(): readonly ReadEntry[] {
    return [...deps.reads.list(), ...deps.landingBook.reads()];
  }

  function prune(at = now()): void {
    const current = deps.activity.list();
    const keepTerminal = new Set(
      current
        .filter((entry) => TERMINAL_STATUSES.has(entry.status) && at - entry.startedAt < KEEP_MS)
        .slice(-KEEP_MAX)
        .map((entry) => entry.requestId),
    );
    deps.activity.update((activity) =>
      activity.filter((entry) => !TERMINAL_STATUSES.has(entry.status) || keepTerminal.has(entry.requestId)),
    );
    const aged = allReads().filter((read) => {
      if (read.status === 'running') return true;
      const at0 = read.concludedAt ?? read.startedAt;
      return at - at0 < KEEP_MS;
    });
    const kept = new Set(aged.slice(-KEEP_MAX).map((read) => read.readId));
    deps.reads.replace(deps.reads.list().filter((read) => kept.has(read.readId)));
    deps.landingBook.retain(kept);
  }

  return {
    revision: () => revision,
    epoch: () => epoch,
    unreadable: () => unreadable,
    bumpRevision() {
      revision += 1;
    },
    serialize() {
      const value: PersistedJournal = {
        revision,
        epoch,
        activity: shownActivity(deps.activity.list()),
        reads: shownReads(allReads()),
        restartRequired: deps.restart.list(),
      };
      return JSON.stringify(value);
    },
    restore(text) {
      const value = JSON.parse(text) as Partial<PersistedJournal>;
      revision = typeof value.revision === 'number' ? value.revision : 0;
      epoch = typeof value.epoch === 'string' ? value.epoch : 'e0';
      deps.activity.restore(Array.isArray(value.activity) ? value.activity : []);
      const restoredReads = Array.isArray(value.reads) ? value.reads : [];
      deps.reads.replace(restoredReads.filter((read) => read.purpose !== 'landing'));
      deps.landingBook.restore(restoredReads.filter((read) => read.purpose === 'landing'));
      deps.restart.replace(Array.isArray(value.restartRequired) ? value.restartRequired : []);
      prune();
      deps.bump();
    },
    prune,
    interrupt() {
      epoch = `e${Number(epoch.slice(1)) + 1}`;
      deps.restart.interrupt(deps.activity.list());
      deps.activity.interrupt();
      deps.reads.interrupt();
      deps.landingBook.interrupt();
      deps.bump();
    },
    markUnreadable(reason) {
      unreadable = reason;
      deps.bump();
    },
    clearUnreadable() {
      if (unreadable === undefined) return;
      unreadable = undefined;
      deps.bump();
    },
  };
}
