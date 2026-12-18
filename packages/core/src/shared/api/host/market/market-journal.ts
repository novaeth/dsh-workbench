import { randomUUID } from 'node:crypto';
import { now } from '@dsh-workbench/shared/host';
import type {
  ActivityEntry,
  ActivityFailureCode,
  LandingKind,
  MarketSnapshotFacts,
  ReadEntry,
  ReadReason,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  TERMINAL_STATUSES,
  WORKING_MAX_AGE_MS,
  WORKING_STALL_FAILURE,
  definedOf,
  delayOf,
  exhaustedOf,
  isWorkbenchActivity,
  restartKindOf,
  workbenchWaitOf,
} from './market-journal-kit';
import type { JournalReadStart, JournalStart, LandingRead } from './market-journal-kit';
import { MarketJournalBase } from './market-journal-base';
import { resultOf, type ActivitySettlement } from './market-journal-backfill';
import { confirmationTargetsOf, latestTargetEntryOf, runningLandingTargetsOf } from '@/shared/api/market-journal-inspect';

export type { ActivitySettlement } from './market-journal-backfill';

export {
  LANDING_BACKOFF_MS,
  LANDING_MAX_ATTEMPTS,
  LANDING_MAX_AGE_MS,
  WORKBENCH_POLL_MS,
  WORKBENCH_POLL_SLOW_MS,
  WORKBENCH_FAST_WINDOW_MS,
  WORKING_MAX_AGE_MS,
  isWorkbenchActivity,
  restartKindOf,
} from './market-journal-kit';
export type {
  JournalIntent,
  JournalReadStart,
  JournalStart,
  LandingRead,
  PersistedJournal,
} from './market-journal-kit';


function revivableOf(entry: ActivityEntry): boolean {
  return entry.status === 'unconfirmed' && entry.failureCode === 'confirmation-failed';
}

const FAILURE_OUTPUT_LIMIT = 4000;

function clippedOutput(text: string): string {
  if (text.length <= FAILURE_OUTPUT_LIMIT) return text;
  const head = text.slice(0, 800);
  const tail = text.slice(-(FAILURE_OUTPUT_LIMIT - 800));
  return `${head}\n…\n${tail}`;
}

export class MarketJournal extends MarketJournalBase {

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
        ...definedOf('label', input.label),
        ...definedOf('origin', input.origin),
        ...definedOf('version', input.version),
        ...definedOf('verb', input.verb),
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
        ...definedOf('version', version),
        ...definedOf('beforeVersion', beforeVersion),
        ...definedOf('selfUpdateAt', selfUpdateAt),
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
      ...definedOf('kind', settlement.kind),
      ...definedOf('landing', settlement.landing),
      ...definedOf('target', settlement.target),
      status: settlement.terminal === true ? 'succeeded' : one.status,
      ...(settlement.terminal === true ? definedOf('result', resultOf(outcome)) : {}),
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
      ...definedOf('result', resultOf(one.outcome) ?? (one.kind === 'removing' ? 'removed' : 'installed')),
    }));
    this.recordTrace({ type: 'terminal', requestId, target: entry?.target, status: 'succeeded', at: now() });
    if (entry !== undefined) this.clearRestartOf(requestId);
  }

  failActivity(
    requestId: string,
    input: {
      readonly code: ActivityFailureCode;
      readonly restored?: string;
      readonly detail?: string;
      readonly command?: string;
      readonly exitCode?: number | null;
      readonly output?: string;
    },
  ): void {
    this.activity = this.activity.map((entry) =>
      entry.requestId === requestId
        ? {
            ...entry,
            status: 'failed',
            failureCode: input.code,
            ...definedOf('restored', input.restored),
            ...definedOf('failure', input.detail),
            ...definedOf('failureCommand', input.command),
            ...definedOf('failureExitCode', input.exitCode),
            ...definedOf('failureOutput', input.output === undefined ? undefined : clippedOutput(input.output)),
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
        const result = resultOf(entry.outcome) ?? (entry.kind === 'removing' ? 'removed' : 'installed');
        results.set(entry.requestId, result);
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

  private clearRestartOf(requestId: string): void {
    const entry = this.activity.find((one) => one.requestId === requestId);
    if (entry !== undefined) this.restart = this.restart.filter((record) => record.target !== entry.target);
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
