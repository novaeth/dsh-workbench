import { MARKET_JOURNAL_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  ActivityEntry,
  MarketJournalSnapshot,
  MarketSnapshot,
  MarketSnapshotFacts,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  createLandingBook,
  type LandingView,
  type MarketLandingFace,
} from './market-landing-book';
import {
  createActivityLedger,
  shownActivity,
  type ActivityLedger,
  type JournalBumpReason,
} from './market-journal-activity';
import {
  createReadTracker,
  shownReads,
  type ReadTracker,
} from './market-journal-reads';
import {
  createRestartBook,
  restartKindOf,
  type RestartRequiredInput,
} from './market-journal-restart';
import { createJournalPersistence, KEEP_MAX, KEEP_MS } from './market-journal-persist';

export { WORKING_STALL_FAILURE } from './market-landing-book';
export type {
  ActivityFailureInput,
  LandingConclusion,
  LandingRead,
  LandingView,
} from './market-landing-book';
export type {
  ActivitySettlement,
  JournalBumpReason,
  JournalIntent,
  JournalStart,
} from './market-journal-activity';
export type {
  ReadOutcome,
  ReadProgressReport,
  TrackSpec,
  TrackedRead,
} from './market-journal-reads';
export type { RestartRequiredInput } from './market-journal-restart';
export type { PersistedJournal } from './market-journal-persist';
export { KEEP_MAX, KEEP_MS, restartKindOf };

export interface MarketQueryFace {
  snapshot(facts: MarketSnapshotFacts, serverNow?: number): MarketSnapshot;
  journalSnapshot(serverNow?: number, includeTrace?: boolean): MarketJournalSnapshot;
  activityOf(requestId: string): ActivityEntry | undefined;
  landingView(): LandingView;
}

export type MarketWriteFace = Pick<
  ActivityLedger,
  | 'begin'
  | 'landing'
  | 'rekey'
  | 'setOutcome'
  | 'landed'
  | 'failActivity'
  | 'cancelActivity'
  | 'overriddenActivity'
  | 'activityProgress'
> & {
  restartRequired(input: RestartRequiredInput): void;
};

export type MarketReadsFace = Pick<ReadTracker, 'track'>;

export interface MarketStoreFace {
  serialize(): string;
  restore(text: string): void;
  prune(at?: number): void;
  interrupt(): void;
  markUnreadable(reason: string): void;
  clearUnreadable(): void;
  subscribe(listener: (reason: JournalBumpReason) => void): () => void;
}

export interface MarketJournal {
  readonly query: MarketQueryFace;
  readonly write: MarketWriteFace;
  readonly reads: MarketReadsFace;
  readonly store: MarketStoreFace;
  readonly landing: MarketLandingFace;
}

declare module '@/kernel/host/host-ports' {
  interface HostPorts {
    [MARKET_JOURNAL_SERVICE]: MarketJournal;
  }
}

export function createMarketJournal(): MarketJournal {
  const listeners = new Set<(reason: JournalBumpReason) => void>();
  function bump(reason: JournalBumpReason = 'structural'): void {
    persistence.bumpRevision();
    for (const listener of [...listeners]) listener(reason);
  }

  const restart = createRestartBook({ bump: () => bump() });
  const activity = createActivityLedger({
    bump: (reason) => bump(reason),
    clearRestart: (target) => restart.clearTarget(target),
  });
  const reads = createReadTracker({ bump: (reason) => bump(reason) });
  const landingBook = createLandingBook({
    activity: () => activity.list(),
    restart: () => restart.list(),
    updateActivity: (change) => {
      activity.update(change);
    },
    updateRestart: (change) => {
      restart.update(change);
    },
    landed: (requestId) => activity.landed(requestId),
    failActivity: (requestId, input) => activity.failActivity(requestId, input),
    bump: () => bump(),
  });
  const persistence = createJournalPersistence({ activity, reads, restart, landingBook, bump: () => bump() });

  function journalSnapshotOf(serverNow = now(), includeTrace = false): MarketJournalSnapshot {
    const trace = activity.traces();
    const unreadable = persistence.unreadable();
    return {
      revision: persistence.revision(),
      epoch: persistence.epoch(),
      serverNow,
      activity: shownActivity(activity.list()),
      reads: shownReads([...reads.list(), ...landingBook.reads()]),
      restartRequired: restart.list(),
      ...(includeTrace && trace.length > 0 ? { progressTrace: trace.slice(-50) } : {}),
      ...(unreadable === undefined ? {} : { journalError: unreadable }),
    };
  }

  const query: MarketQueryFace = {
    snapshot(facts, serverNow = now()) {
      return { ...journalSnapshotOf(serverNow), facts };
    },
    journalSnapshot: journalSnapshotOf,
    activityOf: (requestId) => activity.activityOf(requestId),
    landingView: () => landingBook.view(),
  };

  const write: MarketWriteFace = {
    begin: (input) => activity.begin(input),
    landing: (requestId, version, beforeVersion, selfUpdateAt, at) =>
      activity.landing(requestId, version, beforeVersion, selfUpdateAt, at),
    rekey: (requestId, target, landing) => activity.rekey(requestId, target, landing),
    setOutcome: (requestId, settlement) => activity.setOutcome(requestId, settlement),
    landed: (requestId) => activity.landed(requestId),
    failActivity: (requestId, input) => activity.failActivity(requestId, input),
    cancelActivity: (requestId) => activity.cancelActivity(requestId),
    overriddenActivity: (requestId) => activity.overriddenActivity(requestId),
    activityProgress: (requestId, progress) => activity.activityProgress(requestId, progress),
    restartRequired: (input) => restart.restartRequired(input),
  };

  const readsFace: MarketReadsFace = {
    track: (spec, work) => reads.track(spec, work),
  };

  const store: MarketStoreFace = {
    serialize: () => persistence.serialize(),
    restore: (text) => persistence.restore(text),
    prune: (at) => persistence.prune(at),
    interrupt: () => persistence.interrupt(),
    markUnreadable: (reason) => persistence.markUnreadable(reason),
    clearUnreadable: () => persistence.clearUnreadable(),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return { query, write, reads: readsFace, store, landing: landingBook };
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
