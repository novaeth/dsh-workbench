import { randomUUID } from 'node:crypto';
import { activityOutcomeOf, now, optionalOf, targetKindOf } from '@dsh-workbench/shared/host-internal';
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

function landingBaseOf(entry: ActivityEntry): number {
  return entry.landingStartedAt ?? entry.startedAt;
}

function exhaustedOf(entry: ActivityEntry, at: number): boolean {
  if (isWorkbenchActivity(entry)) return false;
  const attempts = entry.landingAttempts ?? 0;
  return attempts >= LANDING_MAX_ATTEMPTS || at - landingBaseOf(entry) >= LANDING_MAX_AGE_MS;
}

function workbenchWaitOf(entry: ActivityEntry, at: number): number {
  const base = entry.selfUpdateAt ?? entry.startedAt;
  return at - base < WORKBENCH_FAST_WINDOW_MS ? WORKBENCH_POLL_MS : WORKBENCH_POLL_SLOW_MS;
}

function delayOf(entry: ActivityEntry, at: number): number {
  if (isWorkbenchActivity(entry)) {
    return Math.max(0, (entry.lastLandingAt ?? entry.startedAt) + workbenchWaitOf(entry, at) - at);
  }
  const attempts = entry.landingAttempts ?? 0;
  const backoff = LANDING_BACKOFF_MS[Math.min(attempts, LANDING_BACKOFF_MS.length - 1)];
  return Math.max(0, (entry.lastLandingAt ?? landingBaseOf(entry)) + backoff - at);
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

function resultOf(outcome: ActivityOutcome | undefined): 'installed' | 'removed' | undefined {
  if (outcome === undefined) return undefined;
  if (outcome.kind === 'module') return outcome.state === 'removed' ? 'removed' : 'installed';
  if (outcome.kind === 'plugin') return outcome.state === 'removed' || outcome.state === 'kept' ? 'removed' : 'installed';
  if (outcome.kind === 'package') return outcome.state === 'removed' ? 'removed' : 'installed';
  if (outcome.kind === 'dependency') return 'installed';
  if (outcome.kind === 'workbench') return 'installed';
  return undefined;
}

function landedResultOf(entry: ActivityEntry): 'installed' | 'removed' {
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

class JournalCore {
  private revision = 0;
  private epoch = 'e0';
  private activity: ActivityEntry[] = [];
  private reads: ReadEntry[] = [];
  private progressTraces: JournalTrace[] = [];
  private restart: RestartRequired[] = [];
  private unreadable: string | undefined;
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
        ...(input.progress === undefined ? {} : { progress: input.progress }),
      } as ReadEntry,
    ];
    this.bump();
  }

  activityOf(requestId: string): ActivityEntry | undefined {
    return this.activity.find((entry) => entry.requestId === requestId);
  }

  landingWaitMs(at = now(), canVerify = true): number {
    const running = runningLandingTargetsOf(this.reads);
    let wait = Number.POSITIVE_INFINITY;
    for (const entry of this.activity) {
      if (entry.status === 'working') {
        wait = Math.min(
          wait,
          isWorkbenchActivity(entry)
            ? workbenchWaitOf(entry, at)
            : Math.max(0, entry.startedAt + WORKING_MAX_AGE_MS - at),
        );
        continue;
      }
      if (entry.status !== 'awaiting-landing' || running.has(entry.target)) continue;
      if (isWorkbenchActivity(entry)) {
        wait = Math.min(wait, workbenchWaitOf(entry, at));
        continue;
      }
      if (exhaustedOf(entry, at)) return 0;
      wait = Math.min(wait, delayOf(entry, at));
    }
    if (canVerify && this.restart.some((record) => record.state === 'confirming')) return Math.min(wait, 800);
    if (this.activity.some((entry) => entry.status === 'interrupted')) return Math.min(wait, 800);
    return wait;
  }

  beginLandingReads(at = now()): readonly LandingRead[] {
    const running = runningLandingTargetsOf(this.reads);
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
      if (ok && entry !== undefined) {
        results.set(entry.requestId, landedResultOf(entry));
      }
      return { ...read, status: 'completed', outcome: ok ? 'landed' : 'not-landed', concludedAt: at } as ReadEntry;
    });
    this.activity = this.activity.map((entry) => {
      const result = results.get(entry.requestId);
      if (result === undefined || entry.status !== 'awaiting-landing') return entry;
      this.clearRestartOf(entry.requestId);
      return { ...entry, status: 'succeeded', result };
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
        ? { ...entry, status: 'failed', failure: reason, reason, failureCode: 'read-failed' }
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
      (entry) =>
        entry.status === 'working' &&
        !isWorkbenchActivity(entry) &&
        at - entry.startedAt >= WORKING_MAX_AGE_MS,
    );
    if (stalled.length > 0) {
      const ids = new Set(stalled.map((entry) => entry.requestId));
      this.activity = this.activity.map((entry) =>
        ids.has(entry.requestId) && entry.status === 'working'
          ? { ...entry, status: 'interrupted', failure: WORKING_STALL_FAILURE, reason: 'timeout' }
          : entry,
      );
      this.bump();
    }
    const hits = this.activity.filter(
      (entry) => entry.status === 'awaiting-landing' && !isWorkbenchActivity(entry) && exhaustedOf(entry, at),
    );
    if (hits.length === 0) return;
    const requests = new Set(hits.map((entry) => entry.requestId));
    this.reads = this.reads.map((read) =>
      read.status === 'running' && read.purpose === 'landing' && read.requestId !== undefined && requests.has(read.requestId)
        ? ({ ...read, status: 'completed', outcome: 'unchecked', concludedAt: at } as ReadEntry)
        : read,
    );
    this.activity = this.activity.map((entry) =>
      requests.has(entry.requestId)
        ? {
            ...entry,
            status: 'unconfirmed',
            failure: 'confirmation-exhausted',
            failureCode: 'confirmation-failed',
            reason: 'unknown',
          }
        : entry,
    );
    this.bump();
  }

  confirmTarget(target: string, installed: boolean, currentVersion?: string): boolean {
    const record = this.restart.find((one) => one.target === target);
    if (
      record?.version !== undefined &&
      currentVersion !== undefined &&
      record.version !== currentVersion
    ) {
      this.restart = this.restart.map((one) =>
        one.target === target ? { ...one, state: 'pending' } : one,
      );
      this.bump();
      return false;
    }
    const entry = latestTargetEntryOf(this.activity, target);
    if (entry === undefined) {
      if (!installed) return false;
      this.clearRestart(target);
      return true;
    }
    if (entry.status === 'interrupted' && entry.failure === WORKING_STALL_FAILURE) return false;
    const removing = entry.kind === 'removing';
    if (!removing && entry.version !== undefined && currentVersion !== undefined && entry.version !== currentVersion) {
      return false;
    }
    const hit = removing ? !installed : installed;
    if (hit) {
      this.landed(entry.requestId);
      return true;
    }
    this.failActivity(entry.requestId, { code: 'confirmation-failed', detail: 'not-installed' });
    this.restart = this.restart.map((record) =>
      record.target === target ? { ...record, state: 'pending' } : record,
    );
    return true;
  }

  confirmationTargets(): readonly string[] {
    return confirmationTargetsOf(this.activity, this.restart);
  }

  unconfirm(target: string): void {
    const entry = latestTargetEntryOf(this.activity, target);
    if (entry === undefined) {
      const stuck = this.restart.some((record) => record.target === target && record.state === 'confirming');
      if (!stuck) return;
      this.restart = this.restart.map((record) =>
        record.target === target ? { ...record, state: 'pending' } : record,
      );
      this.bump();
      return;
    }
    this.activity = this.activity.map((one) =>
      one.requestId === entry.requestId
        ? { ...one, status: 'unconfirmed', failureCode: 'confirmation-failed', reason: 'unknown' }
        : one,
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
      isWorkbenchActivity(entry)
        ? entry.status === 'working' || entry.status === 'awaiting-landing' || entry.status === 'interrupted'
          ? { ...entry, status: 'awaiting-landing' }
          : entry
        : entry.status === 'working' || entry.status === 'awaiting-landing'
          ? { ...entry, status: 'interrupted' }
          : entry,
    );
    this.reads = this.reads.map((read) =>
      read.status === 'running' ? { ...read, status: 'interrupted' } : read,
    );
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

  clearRestart(target: string): void {
    this.restart = this.restart.filter((record) => record.target !== target);
    this.bump();
  }

  private clearRestartOf(requestId: string): void {
    const entry = this.activity.find((one) => one.requestId === requestId);
    if (entry !== undefined) this.restart = this.restart.filter((record) => record.target !== entry.target);
  }
}

export interface ActivityFailureInput {
  readonly code: ActivityFailureCode;
  readonly restored?: string;
  readonly detail?: string;
  readonly command?: string;
  readonly exitCode?: number | null;
  readonly output?: string;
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

export interface MarketActivityFace {
  begin(input: JournalStart): void;
  landing(requestId: string, version?: string, beforeVersion?: string, selfUpdateAt?: number, at?: number): void;
  rekey(requestId: string, target: string, landing?: LandingKind): void;
  setOutcome(requestId: string, settlement: ActivitySettlement): void;
  landed(requestId: string): void;
  failActivity(requestId: string, input: ActivityFailureInput): void;
  cancelActivity(requestId: string): void;
  overriddenActivity(requestId: string): void;
  fail(requestId: string, failure?: string, reason?: ReadReason): void;
  cancel(requestId: string): void;
  activityProgress(requestId: string, progress: ProgressReport): void;
  activityOf(requestId: string): ActivityEntry | undefined;
  restartRequired(input: RestartRequiredInput): void;
  clearRestart(target: string): void;
  confirmTarget(target: string, installed: boolean, currentVersion?: string): boolean;
  confirmationTargets(): readonly string[];
  unconfirm(target: string): void;
}

export interface MarketReadsFace {
  readStart(input: JournalReadStart): void;
  readProgress(readId: string, progress: ProgressReport): void;
  readComplete(
    readId: string,
    outcome: 'concluded' | 'landed' | 'not-landed' | 'confirmed' | 'not-installed' | 'unchecked',
    at?: number,
  ): void;
  readFailed(readId: string, reason: ReadReason): void;
  landingWaitMs(at?: number, canVerify?: boolean): number;
  beginLandingReads(at?: number): readonly LandingRead[];
  completeLandingReads(
    reads: readonly LandingRead[],
    landed: (entry: ActivityEntry) => boolean,
    at?: number,
  ): void;
  failLandingReads(reads: readonly LandingRead[], reason: ReadReason, at?: number): void;
  retryLandingReads(reads: readonly LandingRead[], at?: number): void;
  exhaust(at?: number): void;
  timeoutRunning(targets?: readonly string[]): void;
}

export interface MarketSnapshotFace {
  snapshot(facts: MarketSnapshotFacts, serverNow?: number): MarketSnapshot;
  journalSnapshot(serverNow?: number, includeTrace?: boolean): MarketJournalSnapshot;
  serialize(): string;
  restore(text: string): void;
  prune(at?: number): void;
  interrupt(): void;
  markUnreadable(reason: string): void;
  clearUnreadable(): void;
  subscribe(listener: (reason: JournalBumpReason) => void): () => void;
}

export interface MarketJournal {
  readonly activity: MarketActivityFace;
  readonly reads: MarketReadsFace;
  readonly snapshot: MarketSnapshotFace;
}

export type LandingJournal = Pick<MarketJournal, 'activity' | 'reads' | 'snapshot'>;

export function createMarketJournal(): MarketJournal {
  const core = new JournalCore();
  return {
    activity: {
      begin: (input) => core.begin(input),
      landing: (requestId, version, beforeVersion, selfUpdateAt, at) =>
        core.landing(requestId, version, beforeVersion, selfUpdateAt, at),
      rekey: (requestId, target, landing) => core.rekey(requestId, target, landing),
      setOutcome: (requestId, settlement) => core.setOutcome(requestId, settlement),
      landed: (requestId) => core.landed(requestId),
      failActivity: (requestId, input) => core.failActivity(requestId, input),
      cancelActivity: (requestId) => core.cancelActivity(requestId),
      overriddenActivity: (requestId) => core.overriddenActivity(requestId),
      fail: (requestId, failure, reason) => core.fail(requestId, failure, reason),
      cancel: (requestId) => core.cancel(requestId),
      activityProgress: (requestId, progress) => core.activityProgress(requestId, progress),
      activityOf: (requestId) => core.activityOf(requestId),
      restartRequired: (input) => core.restartRequired(input),
      clearRestart: (target) => core.clearRestart(target),
      confirmTarget: (target, installed, currentVersion) => core.confirmTarget(target, installed, currentVersion),
      confirmationTargets: () => core.confirmationTargets(),
      unconfirm: (target) => core.unconfirm(target),
    },
    reads: {
      readStart: (input) => core.readStart(input),
      readProgress: (readId, progress) => core.readProgress(readId, progress),
      readComplete: (readId, outcome, at) => core.readComplete(readId, outcome, at),
      readFailed: (readId, reason) => core.readFailed(readId, reason),
      landingWaitMs: (at, canVerify) => core.landingWaitMs(at, canVerify),
      beginLandingReads: (at) => core.beginLandingReads(at),
      completeLandingReads: (reads, landed, at) => core.completeLandingReads(reads, landed, at),
      failLandingReads: (reads, reason, at) => core.failLandingReads(reads, reason, at),
      retryLandingReads: (reads, at) => core.retryLandingReads(reads, at),
      exhaust: (at) => core.exhaust(at),
      timeoutRunning: (targets) => core.timeoutRunning(targets),
    },
    snapshot: {
      snapshot: (facts, serverNow) => core.snapshot(facts, serverNow),
      journalSnapshot: (serverNow, includeTrace) => core.journalSnapshot(serverNow, includeTrace),
      serialize: () => core.serialize(),
      restore: (text) => core.restore(text),
      prune: (at) => core.prune(at),
      interrupt: () => core.interrupt(),
      markUnreadable: (reason) => core.markUnreadable(reason),
      clearUnreadable: () => core.clearUnreadable(),
      subscribe: (listener) => core.subscribe(listener),
    },
  };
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
