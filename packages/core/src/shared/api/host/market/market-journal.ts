import { randomUUID } from 'node:crypto';
import {
  MARKET_JOURNAL_SERVICE,
  activityOutcomeOf,
  optionalOf,
  targetKindOf,
} from '@dsh-workbench/shared/host-internal/base';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  ActivityEntry,
  ActivityFailureCode,
  ActivityKind,
  ActivityOutcome,
  JournalTrace,
  LandingKind,
  MarketActionVerb,
  MarketJournalSnapshot,
  MarketSnapshot,
  MarketSnapshotFacts,
  MarketTargetId,
  ProgressReport,
  ReadEntry,
  ReadReason,
  ReadScope,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { TERMINAL_STATUSES } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  createLandingBook,
  landedResultOf,
  resultOf,
  type ActivityFailureInput,
  type LandingView,
  type MarketLandingBook,
  type MarketLandingFace,
} from './market-landing-book';

export { WORKING_STALL_FAILURE } from './market-landing-book';
export type { ActivityFailureInput, LandingConclusion, LandingRead, LandingView } from './market-landing-book';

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

export type ReadOutcome = 'concluded' | 'landed' | 'not-landed' | 'confirmed' | 'not-installed' | 'unchecked';

export interface TrackedRead<T> {
  readonly outcome: ReadOutcome;
  readonly value: T;
}

export interface TrackSpec {
  readonly purpose: 'global' | 'landing' | 'verification' | 'check';
  readonly scope: ReadScope;
  readonly requestId?: string;
  readonly progress?: ProgressReport;
  readonly failure?: ReadReason;
}

export type ReadProgressReport = (progress: ProgressReport) => void;

export interface PersistedJournal {
  readonly revision: number;
  readonly epoch: string;
  readonly activity: readonly ActivityEntry[];
  readonly reads: readonly ReadEntry[];
  readonly restartRequired: readonly RestartRequired[];
}

export interface ActivitySettlement {
  readonly outcome: ActivityOutcome;
  readonly kind?: ActivityKind;
  readonly landing?: LandingKind;
  readonly target?: MarketTargetId;
  readonly terminal?: boolean;
}

export type JournalBumpReason = 'structural' | 'progress';

const LEGACY_VERB: Readonly<Partial<Record<ActivityKind, MarketActionVerb>>> = {
  installing: 'install',
  'installing-deps': 'install-deps',
  updating: 'update',
  'updating-deps': 'update-deps',
  removing: 'remove',
  migrating: 'migrate-workbench',
  dismissing: 'dismiss-followup',
};

const FAILURE_OUTPUT_LIMIT = 4000;

export function restartKindOf(target: string): 'module' | 'plugin' | 'shared' {
  const kind = targetKindOf(target);
  return kind === 'plugin' || kind === 'shared' ? kind : 'module';
}

function isWorkbenchActivity(entry: ActivityEntry): boolean {
  return entry.target === 'workbench:self';
}

function revivableOf(entry: ActivityEntry): boolean {
  return entry.status === 'unconfirmed' && entry.failureCode === 'confirmation-failed';
}

function clippedOutput(text: string): string {
  if (text.length <= FAILURE_OUTPUT_LIMIT) return text;
  const head = text.slice(0, 800);
  const tail = text.slice(-(FAILURE_OUTPUT_LIMIT - 800));
  return `${head}\n…\n${tail}`;
}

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

function legacyOutcomeOf(entry: ActivityEntry): ActivityOutcome | undefined {
  return activityOutcomeOf({
    target: entry.target,
    ...(entry.result === undefined ? {} : { result: entry.result }),
    status: entry.status,
    kind: entry.kind,
    ...(entry.version === undefined ? {} : { version: entry.version }),
  });
}

function backfillEntry(entry: ActivityEntry): ActivityEntry {
  const verb = entry.verb ?? LEGACY_VERB[entry.kind];
  const outcome = entry.outcome ?? legacyOutcomeOf(entry);
  const failureCode: ActivityFailureCode | undefined =
    entry.failureCode ?? (entry.status === 'failed' && entry.failure !== undefined ? 'write-failed' : undefined);
  return {
    ...entry,
    ...(verb === undefined ? {} : { verb }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(failureCode === undefined ? {} : { failureCode }),
  };
}

function isPromiseLike<T>(value: TrackedRead<T> | Promise<TrackedRead<T>>): value is Promise<TrackedRead<T>> {
  return typeof (value as Promise<TrackedRead<T>>).then === 'function';
}

class JournalCore {
  private revision = 0;
  private epoch = 'e0';
  private activity: ActivityEntry[] = [];
  private trackedReads: ReadEntry[] = [];
  private progressTraces: JournalTrace[] = [];
  private restart: RestartRequired[] = [];
  private unreadable: string | undefined;
  private readonly listeners = new Set<(reason: JournalBumpReason) => void>();
  readonly landingBook: MarketLandingBook = createLandingBook({
    activity: () => this.activity,
    restart: () => this.restart,
    updateActivity: (change) => {
      this.activity = change(this.activity);
    },
    updateRestart: (change) => {
      this.restart = change(this.restart);
    },
    landed: (requestId) => this.landed(requestId),
    failActivity: (requestId, input) => this.failActivity(requestId, input),
    bump: () => this.bump(),
  });

  private allReads(): readonly ReadEntry[] {
    return [...this.trackedReads, ...this.landingBook.reads()];
  }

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
    const aged = this.allReads().filter((read) => {
      if (read.status === 'running') return true;
      const at0 = read.concludedAt ?? read.startedAt;
      return at - at0 < KEEP_MS;
    });
    const kept = new Set(aged.slice(-KEEP_MAX).map((read) => read.readId));
    this.trackedReads = this.trackedReads.filter((read) => kept.has(read.readId));
    this.landingBook.retain(kept);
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
      reads: shownReads(this.allReads()),
      restartRequired: this.restart,
      ...(includeTrace && this.progressTraces.length > 0
        ? { progressTrace: this.progressTraces.slice(-50) }
        : {}),
      ...(this.unreadable === undefined ? {} : { journalError: this.unreadable }),
    };
  }

  private recordTrace(trace: JournalTrace): void {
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
      ...optionalOf('planId', progress.planId),
      done: progress.done,
      total: progress.total,
      ...optionalOf('stage', progress.stage),
      ...optionalOf('action', progress.action),
      ...optionalOf('source', progress.source),
      ...optionalOf('site', progress.site),
      ...(progress.retryReason === undefined ? {} : { retryReason: progress.retryReason }),
      ...(progress.retryDetail === undefined ? {} : { retryDetail: progress.retryDetail }),
      ...(progress.retryCommand === undefined ? {} : { retryCommand: progress.retryCommand }),
      at: progress.at,
      reset,
    });
    this.activity = this.activity.map((one) => (one.requestId === requestId ? { ...one, progress } : one));
    this.bump('progress');
  }

  private readProgress(readId: string, progress: ProgressReport): void {
    const read = this.trackedReads.find((one) => one.readId === readId);
    if (read === undefined || read.status !== 'running') return;
    this.trackedReads = this.trackedReads.map((one) => (one.readId === readId ? { ...one, progress } : one));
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
      reads: shownReads(this.allReads()),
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
    const restoredReads = Array.isArray(value.reads) ? value.reads : [];
    this.trackedReads = restoredReads.filter((read) => read.purpose !== 'landing');
    this.landingBook.restore(restoredReads.filter((read) => read.purpose === 'landing'));
    this.restart = Array.isArray(value.restartRequired) ? value.restartRequired : [];
    this.prune();
    this.bump();
  }

  private patchActivity(
    requestId: string,
    patch: (entry: ActivityEntry) => ActivityEntry,
  ): void {
    this.activity = this.activity.map((entry) => (entry.requestId === requestId ? patch(entry) : entry));
    this.bump();
  }

  private bump(reason: JournalBumpReason = 'structural'): void {
    this.revision += 1;
    for (const listener of [...this.listeners]) listener(reason);
  }

  begin(input: JournalStart): void {
    if (this.activity.some((entry) => entry.requestId === input.requestId)) return;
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
        ...optionalOf('label', input.label),
        ...optionalOf('origin', input.origin),
        ...optionalOf('version', input.version),
        ...optionalOf('verb', input.verb),
      },
    ];
    this.recordTrace({
      type: 'begin',
      requestId: input.requestId,
      target: input.target,
      kind: input.kind,
      at,
    });
    this.bump();
  }

  landing(
    requestId: string,
    version?: string,
    beforeVersion?: string,
    selfUpdateAt?: number,
    at = now(),
  ): void {
    this.patchActivity(requestId, (entry) => {
      const revivable = revivableOf(entry);
      if (TERMINAL_STATUSES.has(entry.status) && !revivable) return entry;
      const base = revivable
        ? { ...entry, failure: undefined, failureCode: undefined, reason: undefined }
        : entry;
      return {
        ...base,
        status: 'awaiting-landing',
        ...(isWorkbenchActivity(entry) ? {} : { landingStartedAt: at }),
        ...optionalOf('version', version),
        ...optionalOf('beforeVersion', beforeVersion),
        ...optionalOf('selfUpdateAt', selfUpdateAt),
      };
    });
    this.recordTrace({
      type: 'landing',
      requestId,
      target: this.activityOf(requestId)?.target,
      at,
      ...(version === undefined ? {} : { result: version }),
    });
  }

  rekey(requestId: string, target: string, landing?: LandingKind): void {
    this.patchActivity(requestId, (entry) => ({
      ...entry,
      target,
      ...(landing === undefined ? {} : { landing }),
    }));
  }

  setOutcome(requestId: string, settlement: ActivitySettlement): void {
    const entry = this.activity.find((one) => one.requestId === requestId);
    if (entry === undefined) return;
    const outcome = settlement.outcome;
    this.patchActivity(requestId, (one) => ({
      ...one,
      outcome,
      ...optionalOf('kind', settlement.kind),
      ...optionalOf('landing', settlement.landing),
      ...optionalOf('target', settlement.target),
      status: settlement.terminal === true ? 'succeeded' : one.status,
      ...(settlement.terminal === true ? optionalOf('result', resultOf(outcome)) : {}),
    }));
    if (settlement.terminal === true) {
      this.recordTrace({
        type: 'terminal',
        requestId,
        target: entry.target,
        status: 'succeeded',
        at: now(),
      });
      this.clearRestartOf(requestId);
    }
  }

  landed(requestId: string): void {
    const entry = this.activity.find((one) => one.requestId === requestId);
    this.patchActivity(requestId, (one) => ({
      ...one,
      status: 'succeeded',
      ...optionalOf('result', landedResultOf(one)),
    }));
    this.recordTrace({ type: 'terminal', requestId, target: entry?.target, status: 'succeeded', at: now() });
    if (entry !== undefined) this.clearRestartOf(requestId);
  }

  failActivity(requestId: string, input: ActivityFailureInput): void {
    this.activity = this.activity.map((entry) =>
      entry.requestId === requestId
        ? {
            ...entry,
            status: 'failed',
            failureCode: input.code,
            ...optionalOf('restored', input.restored),
            ...optionalOf('failure', input.detail),
            ...optionalOf('failureCommand', input.command),
            ...optionalOf('failureExitCode', input.exitCode),
            ...optionalOf('failureOutput', input.output === undefined ? undefined : clippedOutput(input.output)),
          }
        : entry,
    );
    this.recordTrace({
      type: 'terminal',
      requestId,
      target: this.activityOf(requestId)?.target,
      status: 'failed',
      code: input.code,
      ...(input.detail === undefined ? {} : { detail: input.detail }),
      at: now(),
    });
    this.bump();
  }

  cancelActivity(requestId: string): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, status: 'cancelled' }));
    this.recordTrace({ type: 'terminal', requestId, target: this.activityOf(requestId)?.target, status: 'cancelled', at: now() });
  }

  overriddenActivity(requestId: string): void {
    this.patchActivity(requestId, (entry) => ({ ...entry, status: 'overridden', failureCode: 'overridden' }));
    this.recordTrace({ type: 'terminal', requestId, target: this.activityOf(requestId)?.target, status: 'overridden', at: now() });
  }

  private readStart(readId: string, spec: TrackSpec): void {
    this.trackedReads = [
      ...this.trackedReads,
      {
        readId,
        purpose: spec.purpose,
        scope: spec.scope,
        status: 'running',
        startedAt: now(),
        ...optionalOf('requestId', spec.requestId),
        ...optionalOf('progress', spec.progress),
      } as ReadEntry,
    ];
    this.bump();
  }

  activityOf(requestId: string): ActivityEntry | undefined {
    return this.activity.find((entry) => entry.requestId === requestId);
  }

  landingView(): LandingView {
    return this.landingBook.view();
  }

  private readComplete(readId: string, outcome: ReadOutcome, at = now()): void {
    this.trackedReads = this.trackedReads.map((read) =>
      read.readId === readId && read.status === 'running'
        ? ({ ...read, status: 'completed', outcome, concludedAt: at } as ReadEntry)
        : read,
    );
    this.bump();
  }

  private readFailed(readId: string, reason: ReadReason): void {
    this.trackedReads = this.trackedReads.map((read) =>
      read.readId === readId && (read.status === 'running' || read.status === 'completed')
        ? ({ ...read, status: 'failed', reason } as ReadEntry)
        : read,
    );
    this.bump();
  }

  track<T>(
    spec: TrackSpec,
    work: (report: ReadProgressReport) => TrackedRead<T> | Promise<TrackedRead<T>>,
  ): T | Promise<T> {
    const readId = randomUUID();
    this.readStart(readId, spec);
    const report: ReadProgressReport = (progress) => this.readProgress(readId, progress);
    const failure = spec.failure ?? 'unknown';
    let settled: TrackedRead<T> | Promise<TrackedRead<T>>;
    try {
      settled = work(report);
    } catch (error) {
      this.readFailed(readId, failure);
      throw error;
    }
    if (isPromiseLike(settled)) {
      return settled.then(
        (done) => {
          this.readComplete(readId, done.outcome);
          return done.value;
        },
        (error: unknown) => {
          this.readFailed(readId, failure);
          throw error;
        },
      );
    }
    this.readComplete(readId, settled.outcome);
    return settled.value;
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
      isWorkbenchActivity(entry)
        ? entry.status === 'working' || entry.status === 'awaiting-landing' || entry.status === 'interrupted'
          ? { ...entry, status: 'awaiting-landing' }
          : entry
        : entry.status === 'working' || entry.status === 'awaiting-landing'
          ? { ...entry, status: 'interrupted' }
          : entry,
    );
    this.trackedReads = this.trackedReads.map((read) =>
      read.status === 'running' ? { ...read, status: 'interrupted' } : read,
    );
    this.landingBook.interrupt();
    this.bump();
  }

  restartRequired(input: RestartRequiredInput): void {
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
        ...optionalOf('version', input.version),
        ...optionalOf('beforeVersion', input.beforeVersion),
      },
    ];
    this.bump();
  }

  private clearRestartOf(requestId: string): void {
    const entry = this.activity.find((one) => one.requestId === requestId);
    if (entry !== undefined) this.restart = this.restart.filter((record) => record.target !== entry.target);
  }
}

export interface RestartRequiredInput {
  readonly target: string;
  readonly kind: 'module' | 'plugin' | 'shared';
  readonly requestId: string;
  readonly reason: 'applied' | 'interrupted' | 'unknown';
  readonly version?: string;
  readonly beforeVersion?: string;
  readonly since?: number;
}

export interface MarketQueryFace {
  snapshot(facts: MarketSnapshotFacts, serverNow?: number): MarketSnapshot;
  journalSnapshot(serverNow?: number, includeTrace?: boolean): MarketJournalSnapshot;
  activityOf(requestId: string): ActivityEntry | undefined;
  landingView(): LandingView;
}

export interface MarketWriteFace {
  begin(input: JournalStart): void;
  landing(requestId: string, version?: string, beforeVersion?: string, selfUpdateAt?: number, at?: number): void;
  rekey(requestId: string, target: string, landing?: LandingKind): void;
  setOutcome(requestId: string, settlement: ActivitySettlement): void;
  landed(requestId: string): void;
  failActivity(requestId: string, input: ActivityFailureInput): void;
  cancelActivity(requestId: string): void;
  overriddenActivity(requestId: string): void;
  activityProgress(requestId: string, progress: ProgressReport): void;
  restartRequired(input: RestartRequiredInput): void;
}

export interface MarketReadsFace {
  track<T>(
    spec: TrackSpec,
    work: (report: ReadProgressReport) => TrackedRead<T> | Promise<TrackedRead<T>>,
  ): T | Promise<T>;
}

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
  const core = new JournalCore();
  return { query: core, write: core, reads: core, store: core, landing: core.landingBook };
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
