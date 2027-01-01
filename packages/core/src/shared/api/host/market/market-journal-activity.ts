import { optionalOf } from '@dsh-workbench/shared/host-internal/runtime';
import { activityOutcomeOf } from '@dsh-workbench/shared/host-internal/supply';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type {
  ActivityEntry,
  ActivityFailureCode,
  ActivityKind,
  ActivityOutcome,
  JournalTrace,
  LandingKind,
  MarketActionVerb,
  MarketTargetId,
  ProgressReport,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { TERMINAL_STATUSES } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { landedResultOf, resultOf, type ActivityFailureInput } from './market-landing-book';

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

export function stripProgress<T extends { readonly progress?: ProgressReport }>(entry: T): T {
  if (entry.progress === undefined) return entry;
  const { progress: _progress, ...rest } = entry;
  return rest as T;
}

export function shownActivity(activity: readonly ActivityEntry[]): readonly ActivityEntry[] {
  return activity.map((entry) => (TERMINAL_STATUSES.has(entry.status) ? stripProgress(entry) : entry));
}

export function traceOfProgress(
  requestId: string,
  entry: Pick<ActivityEntry, 'target' | 'kind'>,
  progress: ProgressReport,
  reset: boolean,
): JournalTrace {
  return {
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
    ...optionalOf('retryReason', progress.retryReason),
    ...optionalOf('retryDetail', progress.retryDetail),
    ...optionalOf('retryCommand', progress.retryCommand),
    at: progress.at,
    reset,
  };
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

export interface ActivityLedgerDeps {
  bump(reason?: JournalBumpReason): void;
  clearRestart(target: string): void;
}

export interface ActivityLedger {
  list(): readonly ActivityEntry[];
  shown(): readonly ActivityEntry[];
  traces(): readonly JournalTrace[];
  update(change: (activity: readonly ActivityEntry[]) => ActivityEntry[]): void;
  restore(saved: readonly ActivityEntry[]): void;
  interrupt(): void;
  begin(input: JournalStart): void;
  landing(
    requestId: string,
    version?: string,
    beforeVersion?: string,
    selfUpdateAt?: number,
    at?: number,
  ): void;
  rekey(requestId: string, target: string, landing?: LandingKind): void;
  setOutcome(requestId: string, settlement: ActivitySettlement): void;
  landed(requestId: string): void;
  failActivity(requestId: string, input: ActivityFailureInput): void;
  cancelActivity(requestId: string): void;
  overriddenActivity(requestId: string): void;
  activityProgress(requestId: string, progress: ProgressReport): void;
  activityOf(requestId: string): ActivityEntry | undefined;
}

export function createActivityLedger(deps: ActivityLedgerDeps): ActivityLedger {
  let activity: ActivityEntry[] = [];
  let progressTraces: JournalTrace[] = [];

  function recordTrace(trace: JournalTrace): void {
    progressTraces = [...progressTraces, trace].slice(-200);
  }

  function patchActivity(requestId: string, patch: (entry: ActivityEntry) => ActivityEntry): void {
    activity = activity.map((entry) => (entry.requestId === requestId ? patch(entry) : entry));
    deps.bump();
  }

  function activityOf(requestId: string): ActivityEntry | undefined {
    return activity.find((entry) => entry.requestId === requestId);
  }

  return {
    list: () => activity,
    shown: () => shownActivity(activity),
    traces: () => progressTraces,
    update(change) {
      activity = change(activity);
    },
    restore(saved) {
      activity = saved.map((entry) => {
        const backfilled = backfillEntry(entry);
        return isWorkbenchActivity(backfilled) && backfilled.status === 'interrupted'
          ? { ...backfilled, status: 'awaiting-landing' }
          : backfilled;
      });
    },
    interrupt() {
      activity = activity.map((entry) =>
        isWorkbenchActivity(entry)
          ? entry.status === 'working' || entry.status === 'awaiting-landing' || entry.status === 'interrupted'
            ? { ...entry, status: 'awaiting-landing' }
            : entry
          : entry.status === 'working' || entry.status === 'awaiting-landing'
            ? { ...entry, status: 'interrupted' }
            : entry,
      );
    },
    begin(input) {
      if (activity.some((entry) => entry.requestId === input.requestId)) return;
      const at = input.startedAt ?? now();
      activity = [
        ...activity,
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
      recordTrace({
        type: 'begin',
        requestId: input.requestId,
        target: input.target,
        kind: input.kind,
        at,
      });
      deps.bump();
    },
    landing(requestId, version, beforeVersion, selfUpdateAt, at = now()) {
      patchActivity(requestId, (entry) => {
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
      recordTrace({
        type: 'landing',
        requestId,
        target: activityOf(requestId)?.target,
        at,
        ...(version === undefined ? {} : { result: version }),
      });
    },
    rekey(requestId, target, landing) {
      patchActivity(requestId, (entry) => ({
        ...entry,
        target,
        ...(landing === undefined ? {} : { landing }),
      }));
    },
    setOutcome(requestId, settlement) {
      const entry = activityOf(requestId);
      if (entry === undefined) return;
      const outcome = settlement.outcome;
      patchActivity(requestId, (one) => ({
        ...one,
        outcome,
        ...optionalOf('kind', settlement.kind),
        ...optionalOf('landing', settlement.landing),
        ...optionalOf('target', settlement.target),
        status: settlement.terminal === true ? 'succeeded' : one.status,
        ...(settlement.terminal === true ? optionalOf('result', resultOf(outcome)) : {}),
      }));
      if (settlement.terminal === true) {
        recordTrace({
          type: 'terminal',
          requestId,
          target: entry.target,
          status: 'succeeded',
          at: now(),
        });
        deps.clearRestart(entry.target);
      }
    },
    landed(requestId) {
      const entry = activityOf(requestId);
      patchActivity(requestId, (one) => ({
        ...one,
        status: 'succeeded',
        ...optionalOf('result', landedResultOf(one)),
      }));
      recordTrace({ type: 'terminal', requestId, target: entry?.target, status: 'succeeded', at: now() });
      if (entry !== undefined) deps.clearRestart(entry.target);
    },
    failActivity(requestId, input) {
      activity = activity.map((entry) =>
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
      recordTrace({
        type: 'terminal',
        requestId,
        target: activityOf(requestId)?.target,
        status: 'failed',
        code: input.code,
        ...(input.detail === undefined ? {} : { detail: input.detail }),
        at: now(),
      });
      deps.bump();
    },
    cancelActivity(requestId) {
      patchActivity(requestId, (entry) => ({ ...entry, status: 'cancelled' }));
      recordTrace({ type: 'terminal', requestId, target: activityOf(requestId)?.target, status: 'cancelled', at: now() });
    },
    overriddenActivity(requestId) {
      patchActivity(requestId, (entry) => ({ ...entry, status: 'overridden', failureCode: 'overridden' }));
      recordTrace({ type: 'terminal', requestId, target: activityOf(requestId)?.target, status: 'overridden', at: now() });
    },
    activityProgress(requestId, progress) {
      const entry = activityOf(requestId);
      if (entry === undefined || TERMINAL_STATUSES.has(entry.status)) return;
      const previous = [...progressTraces].reverse().find((one) => one.requestId === requestId);
      const reset =
        previous !== undefined && previous.done !== undefined && progress.done < previous.done;
      recordTrace(traceOfProgress(requestId, entry, progress, reset));
      activity = activity.map((one) => (one.requestId === requestId ? { ...one, progress } : one));
      deps.bump('progress');
    },
    activityOf,
  };
}
