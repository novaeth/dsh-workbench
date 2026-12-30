import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  ActivityEntry,
  ActivityFailureCode,
  ActivityOutcome,
  ReadEntry,
  ReadReason,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';

export const WORKING_STALL_FAILURE = 'no-response';

export interface LandingRead {
  readonly readId: string;
  readonly target: string;
  readonly requestId: string;
}

export interface LandingConclusion {
  readonly read: LandingRead;
  readonly outcome: 'landed' | 'not-landed' | 'unchecked';
}

export interface LandingView {
  readonly entries: readonly ActivityEntry[];
  readonly runningLanding: ReadonlySet<string>;
  readonly confirming: readonly string[];
}

export interface ActivityFailureInput {
  readonly code: ActivityFailureCode;
  readonly restored?: string;
  readonly detail?: string;
  readonly command?: string;
  readonly exitCode?: number | null;
  readonly output?: string;
}

export interface LandingLedger {
  activity(): readonly ActivityEntry[];
  restart(): readonly RestartRequired[];
  updateActivity(change: (activity: readonly ActivityEntry[]) => ActivityEntry[]): void;
  updateRestart(change: (restart: readonly RestartRequired[]) => RestartRequired[]): void;
  landed(requestId: string): void;
  failActivity(requestId: string, input: ActivityFailureInput): void;
  bump(): void;
}

export interface MarketLandingFace {
  view(): LandingView;
  open(attempts: readonly LandingRead[], at?: number): void;
  conclude(concluded: readonly LandingConclusion[], at?: number): void;
  fail(reads: readonly LandingRead[], reason: ReadReason, at?: number): void;
  exhaust(requestIds: readonly string[], at?: number): void;
  stall(requestIds: readonly string[]): void;
  confirm(target: string, installed: boolean, currentVersion?: string): boolean;
  unconfirm(target: string): void;
}

export interface MarketLandingBook extends MarketLandingFace {
  reads(): readonly ReadEntry[];
  restore(reads: readonly ReadEntry[]): void;
  interrupt(): void;
  retain(keep: ReadonlySet<string>): void;
}

export function resultOf(outcome: ActivityOutcome | undefined): 'installed' | 'removed' | undefined {
  if (outcome === undefined) return undefined;
  if (outcome.kind === 'module') return outcome.state === 'removed' ? 'removed' : 'installed';
  if (outcome.kind === 'plugin') return outcome.state === 'removed' || outcome.state === 'kept' ? 'removed' : 'installed';
  if (outcome.kind === 'package') return outcome.state === 'removed' ? 'removed' : 'installed';
  if (outcome.kind === 'dependency') return 'installed';
  if (outcome.kind === 'workbench') return 'installed';
  return undefined;
}

export function landedResultOf(entry: ActivityEntry): 'installed' | 'removed' {
  return resultOf(entry.outcome) ?? (entry.kind === 'removing' ? 'removed' : 'installed');
}

function latestTargetEntryOf(activity: readonly ActivityEntry[], target: string): ActivityEntry | undefined {
  return [...activity]
    .reverse()
    .find((one) => one.target === target && (one.status === 'awaiting-landing' || one.status === 'interrupted'));
}

function confirmationTargetsOf(
  activity: readonly ActivityEntry[],
  restart: readonly RestartRequired[],
): readonly string[] {
  const targets = new Set<string>();
  for (const record of restart) {
    if (record.state === 'confirming') targets.add(record.target);
  }
  for (const entry of activity) {
    if (entry.status === 'interrupted') targets.add(entry.target);
  }
  return [...targets];
}

function runningLandingTargetsOf(reads: readonly ReadEntry[]): ReadonlySet<string> {
  return new Set(
    reads
      .filter((read) => read.purpose === 'landing' && read.status === 'running')
      .flatMap((read) => (read.scope.mode === 'targets' ? read.scope.targets : [])),
  );
}

export function createLandingBook(ledger: LandingLedger): MarketLandingBook {
  let tickets: ReadEntry[] = [];

  function open(attempts: readonly LandingRead[], at = now()): void {
    if (attempts.length === 0) return;
    const wanted = new Set(attempts.map((attempt) => attempt.requestId));
    tickets = [
      ...tickets,
      ...attempts.map(
        (attempt) =>
          ({
            readId: attempt.readId,
            requestId: attempt.requestId,
            purpose: 'landing',
            scope: { mode: 'targets', targets: [attempt.target] },
            status: 'running',
            startedAt: at,
          }) as ReadEntry,
      ),
    ];
    ledger.updateActivity((activity) =>
      activity.map((entry) =>
        wanted.has(entry.requestId)
          ? { ...entry, landingAttempts: (entry.landingAttempts ?? 0) + 1, lastLandingAt: at }
          : entry,
      ),
    );
    ledger.bump();
  }

  function conclude(concluded: readonly LandingConclusion[], at = now()): void {
    if (concluded.length === 0) return;
    const byRead = new Map(concluded.map((one) => [one.read.readId, one.outcome]));
    const activity = ledger.activity();
    const landed = new Map<string, 'installed' | 'removed'>();
    tickets = tickets.map((read) => {
      const outcome = byRead.get(read.readId);
      if (outcome === undefined || read.status !== 'running') return read;
      if (outcome === 'landed' && read.requestId !== undefined) {
        const entry = activity.find((one) => one.requestId === read.requestId);
        if (entry !== undefined) landed.set(entry.requestId, landedResultOf(entry));
      }
      return { ...read, status: 'completed', outcome, concludedAt: at } as ReadEntry;
    });
    const cleared = new Set<string>();
    ledger.updateActivity((current) =>
      current.map((entry) => {
        const result = landed.get(entry.requestId);
        if (result === undefined || entry.status !== 'awaiting-landing') return entry;
        cleared.add(entry.target);
        return { ...entry, status: 'succeeded', result };
      }),
    );
    if (cleared.size > 0) {
      ledger.updateRestart((restart) => restart.filter((record) => !cleared.has(record.target)));
    }
    ledger.bump();
  }

  function fail(reads: readonly LandingRead[], reason: ReadReason, at = now()): void {
    if (reads.length === 0) return;
    const wanted = new Set(reads.map((read) => read.readId));
    const requests = new Set(reads.map((read) => read.requestId));
    tickets = tickets.map((read) =>
      read.status === 'running' && wanted.has(read.readId)
        ? ({ ...read, status: 'failed', reason, concludedAt: at } as ReadEntry)
        : read,
    );
    ledger.updateActivity((activity) =>
      activity.map((entry) =>
        requests.has(entry.requestId) && entry.status === 'awaiting-landing'
          ? { ...entry, status: 'failed', failure: reason, reason, failureCode: 'read-failed' }
          : entry,
      ),
    );
    ledger.bump();
  }

  function exhaust(requestIds: readonly string[], at = now()): void {
    if (requestIds.length === 0) return;
    const requests = new Set(requestIds);
    tickets = tickets.map((read) =>
      read.status === 'running' && read.purpose === 'landing' && read.requestId !== undefined && requests.has(read.requestId)
        ? ({ ...read, status: 'completed', outcome: 'unchecked', concludedAt: at } as ReadEntry)
        : read,
    );
    ledger.updateActivity((activity) =>
      activity.map((entry) =>
        requests.has(entry.requestId)
          ? {
              ...entry,
              status: 'unconfirmed',
              failure: 'confirmation-exhausted',
              failureCode: 'confirmation-failed',
              reason: 'unknown',
            }
          : entry,
      ),
    );
    ledger.bump();
  }

  function stall(requestIds: readonly string[]): void {
    if (requestIds.length === 0) return;
    const ids = new Set(requestIds);
    ledger.updateActivity((activity) =>
      activity.map((entry) =>
        ids.has(entry.requestId) && entry.status === 'working'
          ? { ...entry, status: 'interrupted', failure: WORKING_STALL_FAILURE, reason: 'timeout' }
          : entry,
      ),
    );
    ledger.bump();
  }

  function confirm(target: string, installed: boolean, currentVersion?: string): boolean {
    const record = ledger.restart().find((one) => one.target === target);
    if (record?.version !== undefined && currentVersion !== undefined && record.version !== currentVersion) {
      ledger.updateRestart((restart) =>
        restart.map((one) => (one.target === target ? { ...one, state: 'pending' } : one)),
      );
      ledger.bump();
      return false;
    }
    const entry = latestTargetEntryOf(ledger.activity(), target);
    if (entry === undefined) {
      if (!installed) return false;
      ledger.updateRestart((restart) => restart.filter((one) => one.target !== target));
      ledger.bump();
      return true;
    }
    if (entry.status === 'interrupted' && entry.failure === WORKING_STALL_FAILURE) return false;
    const removing = entry.kind === 'removing';
    if (!removing && entry.version !== undefined && currentVersion !== undefined && entry.version !== currentVersion) {
      return false;
    }
    const hit = removing ? !installed : installed;
    if (hit) {
      ledger.landed(entry.requestId);
      return true;
    }
    ledger.failActivity(entry.requestId, { code: 'confirmation-failed', detail: 'not-installed' });
    ledger.updateRestart((restart) =>
      restart.map((one) => (one.target === target ? { ...one, state: 'pending' } : one)),
    );
    return true;
  }

  function unconfirm(target: string): void {
    const entry = latestTargetEntryOf(ledger.activity(), target);
    if (entry === undefined) {
      const stuck = ledger.restart().some((record) => record.target === target && record.state === 'confirming');
      if (!stuck) return;
      ledger.updateRestart((restart) =>
        restart.map((record) => (record.target === target ? { ...record, state: 'pending' } : record)),
      );
      ledger.bump();
      return;
    }
    ledger.updateActivity((activity) =>
      activity.map((one) =>
        one.requestId === entry.requestId
          ? { ...one, status: 'unconfirmed', failureCode: 'confirmation-failed', reason: 'unknown' }
          : one,
      ),
    );
    ledger.updateRestart((restart) =>
      restart.map((record) => (record.target === target ? { ...record, state: 'pending' } : record)),
    );
    ledger.bump();
  }

  return {
    view(): LandingView {
      const activity = ledger.activity();
      return {
        entries: activity.slice(),
        runningLanding: runningLandingTargetsOf(tickets),
        confirming: confirmationTargetsOf(activity, ledger.restart()),
      };
    },
    open,
    conclude,
    fail,
    exhaust,
    stall,
    confirm,
    unconfirm,
    reads: () => tickets,
    restore(saved: readonly ReadEntry[]): void {
      tickets = [...saved];
    },
    interrupt(): void {
      tickets = tickets.map((read) => (read.status === 'running' ? { ...read, status: 'interrupted' } : read));
    },
    retain(keep: ReadonlySet<string>): void {
      tickets = tickets.filter((read) => keep.has(read.readId));
    },
  };
}