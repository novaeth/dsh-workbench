import { epochOf } from '@dsh-workbench/shared/lib/time';
import { createLifetime } from '@dsh-workbench/shared/host';
import { randomUUID } from 'node:crypto';
import { targetBodyOfKind } from '@dsh-workbench/shared/host-internal/supply';
import { isNewerVersion, systemTimers, type ClockTimerFns } from '@dsh-workbench/shared/host-internal/runtime';
import { SELF_UPDATE_QUEUED_TTL_MS } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type {
  ActivityEntry,
  ActivityOutcome,
  LandingKind,
  MarketSnapshotFacts,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { isWorkbenchTarget } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type {
  LandingConclusion,
  LandingRead,
  LandingView,
  MarketLandingFace,
} from '@/shared/api/host/market/market-landing-book';
import type {
  MarketQueryFace,
  MarketReadsFace,
  MarketStoreFace,
  MarketWriteFace,
} from '@/shared/api/host/market/market-journal';
import { sharedTargetLandedOf } from './market-verify';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';

export const LANDING_BACKOFF_MS = [800, 2000, 5000, 10000, 30000, 60000] as const;
export const LANDING_MAX_ATTEMPTS = 20;
export const LANDING_MAX_AGE_MS = 600_000;
export const WORKING_MAX_AGE_MS = 600_000;
export const WORKBENCH_POLL_MS = 1_500;
export const WORKBENCH_POLL_SLOW_MS = 60_000;
export const WORKBENCH_FAST_WINDOW_MS = 10 * 60_000;
const VERIFY_MAX_ATTEMPTS = 20;
const FACTS_TIMEOUT_MS = 30_000;
const VERIFY_TIMEOUT_MS = FACTS_TIMEOUT_MS + 15_000;

function unitOf(target: string): string | undefined {
  return targetBodyOfKind(target, 'unit');
}

function pluginOf(target: string): string | undefined {
  return targetBodyOfKind(target, 'plugin');
}

function versionCaughtUp(installed: string, latest: string): boolean {
  return !isNewerVersion(latest, installed);
}

function landingBaseOf(entry: ActivityEntry): number {
  return entry.landingStartedAt ?? entry.startedAt;
}

function exhaustedOf(entry: ActivityEntry, at: number): boolean {
  if (isWorkbenchTarget(entry.target)) return false;
  const attempts = entry.landingAttempts ?? 0;
  return attempts >= LANDING_MAX_ATTEMPTS || at - landingBaseOf(entry) >= LANDING_MAX_AGE_MS;
}

function workbenchWaitOf(entry: ActivityEntry, at: number): number {
  const base = entry.selfUpdateAt ?? entry.startedAt;
  return at - base < WORKBENCH_FAST_WINDOW_MS ? WORKBENCH_POLL_MS : WORKBENCH_POLL_SLOW_MS;
}

function delayOf(entry: ActivityEntry, at: number): number {
  if (isWorkbenchTarget(entry.target)) {
    return Math.max(0, (entry.lastLandingAt ?? entry.startedAt) + workbenchWaitOf(entry, at) - at);
  }
  const attempts = entry.landingAttempts ?? 0;
  const backoff = LANDING_BACKOFF_MS[Math.min(attempts, LANDING_BACKOFF_MS.length - 1)];
  return Math.max(0, (entry.lastLandingAt ?? landingBaseOf(entry)) + backoff - at);
}

export function landingWaitMsOf(view: LandingView, at: number, canVerify = true): number {
  let wait = Number.POSITIVE_INFINITY;
  for (const entry of view.entries) {
    if (entry.status === 'working') {
      wait = Math.min(
        wait,
        isWorkbenchTarget(entry.target)
          ? workbenchWaitOf(entry, at)
          : Math.max(0, entry.startedAt + WORKING_MAX_AGE_MS - at),
      );
      continue;
    }
    if (entry.status !== 'awaiting-landing' || view.runningLanding.has(entry.target)) continue;
    if (isWorkbenchTarget(entry.target)) {
      wait = Math.min(wait, workbenchWaitOf(entry, at));
      continue;
    }
    if (exhaustedOf(entry, at)) return 0;
    wait = Math.min(wait, delayOf(entry, at));
  }
  if (canVerify && view.confirming.length > 0) return Math.min(wait, 800);
  if (view.entries.some((entry) => entry.status === 'interrupted')) return Math.min(wait, 800);
  return wait;
}

export function landingAttemptsOf(view: LandingView, at: number): LandingRead[] {
  const opened: LandingRead[] = [];
  for (const entry of view.entries) {
    if (entry.status !== 'awaiting-landing' || view.runningLanding.has(entry.target)) continue;
    if (exhaustedOf(entry, at) || delayOf(entry, at) > 0) continue;
    opened.push({ readId: randomUUID(), requestId: entry.requestId, target: entry.target });
  }
  return opened;
}

export function exhaustedLandingOf(view: LandingView, at: number): string[] {
  return view.entries
    .filter((entry) => entry.status === 'awaiting-landing' && !isWorkbenchTarget(entry.target) && exhaustedOf(entry, at))
    .map((entry) => entry.requestId);
}

export function stalledWorkingOf(view: LandingView, at: number): string[] {
  return view.entries
    .filter((entry) => entry.status === 'working' && !isWorkbenchTarget(entry.target) && at - entry.startedAt >= WORKING_MAX_AGE_MS)
    .map((entry) => entry.requestId);
}

type VerifyResult = readonly { readonly target: string; readonly installed: boolean }[];

interface PendingRead<T> {
  readonly promise: Promise<T>;
  readonly controller: AbortController;
}

function withTimeout<T>(work: Promise<T>, ms: number, controller: AbortController, clock: ClockTimerFns): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = clock.setTimeout(() => {
      controller.abort();
      reject(new Error('market read timeout'));
    }, ms);
    work.then(
      (value) => {
        clock.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clock.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function completePending<T>(created: PendingRead<T>, release: () => void): void {
  created.promise.then(release, release);
}

function installedVersionOf(facts: MarketSnapshotFacts, target: string): string | undefined {
  const unit = targetBodyOfKind(target, 'unit');
  if (unit === undefined) return undefined;
  return facts.versions.find((one) => one.unit === unit)?.installed;
}

export function landsImmediately(kind: LandingKind): boolean {
  return kind === 'none' || kind === 'migration';
}

export function marketLandedOf(entry: ActivityEntry, facts: MarketSnapshotFacts): boolean {
  const unit = unitOf(entry.target);
  const plugin = pluginOf(entry.target);
  if (landsImmediately(entry.landing)) return true;
  if (entry.landing === 'shared' || entry.landing === 'dependency') {
    return sharedTargetLandedOf(facts, entry.target);
  }
  if (entry.landing === 'workbench') {
    const state = facts.selfUpdate?.state;
    return state === 'ok' || state === 'pending-restart';
  }
  if (entry.landing === 'removal') {
    if (unit !== undefined) {
      return !facts.versions.some((one) => one.unit === unit);
    }
    if (plugin !== undefined) {
      return !facts.plugins.some((one) => one.pkg === plugin || one.name === plugin);
    }
    return false;
  }
  if (entry.landing === 'plugin') {
    const found = facts.plugins.find((one) => one.pkg === plugin || one.name === plugin);
    if (found === undefined) return false;
    if (entry.version !== undefined) return found.installed === entry.version;
    if (found.installed !== undefined && found.latest !== undefined) return versionCaughtUp(found.installed, found.latest);
    return true;
  }
  if (entry.landing === 'capability') {
    const capability = unit === undefined ? undefined : facts.capabilities?.[unit];
    return capability !== undefined && capability.status !== 'unchecked';
  }
  if (unit === undefined) return false;
  if (entry.landing === 'roster') {
    const found = facts.versions.find((one) => one.unit === unit);
    if (found === undefined) return false;
    if (entry.version !== undefined && found.installed !== entry.version) return false;
    return true;
  }
  const found = facts.versions.find((one) => one.unit === unit);
  if (found === undefined) return false;
  if (entry.version !== undefined && found.installed === entry.version) return true;
  if (entry.beforeVersion !== undefined && found.installed !== entry.beforeVersion) return true;
  if (entry.landing === 'version' && found.latest !== undefined) return versionCaughtUp(found.installed, found.latest);
  return entry.version === undefined;
}

export function marketLandingFailureOf(entry: ActivityEntry, facts: MarketSnapshotFacts): string | undefined {
  if (entry.landing === 'workbench' && (facts.selfUpdate?.state === 'failed' || facts.selfUpdate?.state === 'restored')) {
    return 'workbench-update-failed';
  }
  return undefined;
}

interface WorkbenchDecision {
  readonly kind: 'wait' | 'succeed' | 'fail' | 'missing';
  readonly outcome?: ActivityOutcome;
  readonly code?: 'write-failed' | 'restored' | 'workbench-missing';
  readonly detail?: string;
}

function workbenchDecisionOf(entry: ActivityEntry, facts: MarketSnapshotFacts, at: number): WorkbenchDecision {
  const self = facts.selfUpdate;
  const age = at - entry.startedAt;
  if (self === null || self === undefined) return age >= SELF_UPDATE_QUEUED_TTL_MS ? { kind: 'missing' } : { kind: 'wait' };
  if (self.state === 'running' || self.state === 'queued') return { kind: 'wait' };
  const started = entry.selfUpdateAt;
  const submittedAt = self.at === undefined ? Number.NaN : epochOf(self.at);
  const current = started !== undefined && Number.isFinite(submittedAt) && submittedAt >= started;
  if (!current) return age >= SELF_UPDATE_QUEUED_TTL_MS ? { kind: 'missing' } : { kind: 'wait' };
  if (self.state === 'ok' || self.state === 'pending-restart') {
    return {
      kind: 'succeed',
      outcome: {
        kind: 'workbench',
        state: self.state,
        ...(self.version === undefined ? {} : { version: self.version }),
      },
    };
  }
  if (self.state === 'restored') {
    return { kind: 'fail', code: 'restored', detail: self.reason ?? self.failure ?? 'workbench restored' };
  }
  return { kind: 'fail', code: 'write-failed', detail: self.reason ?? self.failure ?? 'workbench update failed' };
}

export interface MarketLanding {
  start(): () => void;
}

export interface LandingJournal {
  readonly query: Pick<MarketQueryFace, 'activityOf' | 'landingView'>;
  readonly write: Pick<MarketWriteFace, 'failActivity' | 'setOutcome'>;
  readonly reads: MarketReadsFace;
  readonly store: Pick<MarketStoreFace, 'subscribe'>;
  readonly landing: MarketLandingFace;
}

export function createMarketLanding(
  journal: LandingJournal,
  facts: (signal?: AbortSignal) => Promise<MarketSnapshotFacts> | MarketSnapshotFacts,
  verify?: (targets: readonly string[], signal?: AbortSignal) => Promise<VerifyResult>,
  clock: ClockTimerFns = systemTimers,
): MarketLanding {
  let timer: unknown | null = null;
  const lifetime = createLifetime();
  let working = false;
  const verifyAttempts = new Map<string, number>();
  let factsRead: PendingRead<MarketSnapshotFacts> | null = null;
  let verifyRead: (PendingRead<VerifyResult> & { readonly targets: readonly string[] }) | null = null;

  const readFacts = async (): Promise<MarketSnapshotFacts> => {
    const pending = factsRead;
    if (pending !== null) return withTimeout(pending.promise, FACTS_TIMEOUT_MS, pending.controller, clock);
    const controller = new AbortController();
    const created: PendingRead<MarketSnapshotFacts> = {
      promise: Promise.resolve().then(() => facts(controller.signal)),
      controller,
    };
    factsRead = created;
    completePending(created, () => {
      if (factsRead === created) factsRead = null;
    });
    return withTimeout(created.promise, FACTS_TIMEOUT_MS, controller, clock);
  };

  const readVerify = async (
    run: (targets: readonly string[], signal: AbortSignal) => Promise<VerifyResult>,
    targets: readonly string[],
  ): Promise<VerifyResult> => {
    const pending = verifyRead;
    if (pending !== null) {
      if (
        pending.targets.length === targets.length &&
        pending.targets.every((target, index) => target === targets[index])
      ) {
        return withTimeout(pending.promise, VERIFY_TIMEOUT_MS, pending.controller, clock);
      }
      await pending.promise.then(
        () => undefined,
        () => undefined,
      );
    }
    const controller = new AbortController();
    const created = {
      promise: Promise.resolve().then(() => run(targets, controller.signal)),
      controller,
      targets,
    };
    verifyRead = created;
    completePending(created, () => {
      if (verifyRead === created) verifyRead = null;
    });
    return withTimeout(created.promise, VERIFY_TIMEOUT_MS, controller, clock);
  };

  let deadline = 0;
  const later = (): void => {
    if (lifetime.disposed) return;
    const at = clock.now();
    const wait = landingWaitMsOf(journal.query.landingView(), at, verify !== undefined);
    if (!Number.isFinite(wait)) return;
    const next = at + Math.max(0, wait);
    if (timer !== null && deadline <= next) return;
    if (timer !== null) clock.clearTimeout(timer);
    deadline = next;
    timer = clock.setTimeout(
      () => {
        timer = null;
        deadline = 0;
        void tick();
      },
      Math.max(0, next - clock.now()),
    );
  };

  const settle = async (): Promise<void> => {
    const openedAt = clock.now();
    const view = journal.query.landingView();
    journal.landing.stall(stalledWorkingOf(view, openedAt));
    journal.landing.exhaust(exhaustedLandingOf(view, openedAt), openedAt);
    const attempts = landingAttemptsOf(journal.query.landingView(), openedAt);
    if (attempts.length === 0) return;
    journal.landing.open(attempts, openedAt);
    let current: MarketSnapshotFacts;
    try {
      current = await readFacts();
    } catch (error) {
      console.warn(logLineOf('market landing read failed'), error);
      journal.landing.conclude(attempts.map((read) => ({ read, outcome: 'unchecked' as const })));
      return;
    }
    const failed: LandingRead[] = [];
    const rest: LandingConclusion[] = [];
    const at = clock.now();
    for (const read of attempts) {
      const entry = journal.query.activityOf(read.requestId);
      if (entry !== undefined && entry.landing === 'workbench') {
        const decision = workbenchDecisionOf(entry, current, at);
        if (decision.kind === 'wait') {
          journal.landing.conclude([{ read, outcome: 'unchecked' }], at);
          continue;
        }
        const finish = (settleOne: () => void): void => {
          settleOne();
          journal.landing.conclude([{ read, outcome: 'not-landed' }], at);
        };
        if (decision.kind === 'missing') {
          finish(() => journal.write.failActivity(read.requestId, { code: 'workbench-missing' }));
          continue;
        }
        if (decision.kind === 'succeed' && decision.outcome !== undefined) {
          const outcome = decision.outcome;
          finish(() => journal.write.setOutcome(read.requestId, { outcome, terminal: true }));
          continue;
        }
        if (decision.kind === 'fail' && decision.code !== undefined) {
          const code = decision.code;
          finish(() => journal.write.failActivity(read.requestId, { code, detail: decision.detail }));
          continue;
        }
      }
      if (entry !== undefined && marketLandingFailureOf(entry, current) !== undefined) failed.push(read);
      else rest.push({ read, outcome: entry !== undefined && marketLandedOf(entry, current) ? 'landed' : 'not-landed' });
    }
    if (failed.length > 0) journal.landing.fail(failed, 'unknown');
    if (rest.length > 0) journal.landing.conclude(rest);
  };

  const verifyConfirming = async (): Promise<void> => {
    if (verify === undefined) return;
    const pending = journal.query.landingView().confirming;
    if (pending.length === 0) {
      verifyAttempts.clear();
      return;
    }
    for (const target of [...verifyAttempts.keys()]) {
      if (!pending.includes(target)) verifyAttempts.delete(target);
    }
    let current: MarketSnapshotFacts;
    let result: VerifyResult;
    try {
      current = await readFacts();
      result = await readVerify(verify, pending);
    } catch (error) {
      console.warn(logLineOf('market verification failed'), error);
      try {
        await journal.reads.track(
          { purpose: 'verification', scope: { mode: 'targets', targets: pending } },
          () => {
            throw error;
          },
        );
      } catch (recorded) {
        if (recorded !== error) throw recorded;
      }
      return;
    }
    const returned = new Set(result.map((one) => one.target));
    for (const one of result) {
      const confirmed = await journal.reads.track(
        { purpose: 'verification', scope: { mode: 'targets', targets: [one.target] } },
        () => {
          const hit = journal.landing.confirm(
            one.target,
            one.installed,
            installedVersionOf(current, one.target),
          );
          return {
            outcome: hit ? (one.installed ? 'confirmed' : 'not-installed') : 'unchecked',
            value: hit,
          };
        },
      );
      if (confirmed) {
        verifyAttempts.delete(one.target);
        continue;
      }
      const attempts = (verifyAttempts.get(one.target) ?? 0) + 1;
      verifyAttempts.set(one.target, attempts);
      if (attempts >= VERIFY_MAX_ATTEMPTS) journal.landing.unconfirm(one.target);
    }
    for (const target of pending) {
      if (returned.has(target)) continue;
      const attempts = (verifyAttempts.get(target) ?? 0) + 1;
      verifyAttempts.set(target, attempts);
      if (attempts >= VERIFY_MAX_ATTEMPTS) journal.landing.unconfirm(target);
    }
  };

  const tick = async (): Promise<void> => {
    if (lifetime.disposed || working) return;
    working = true;
    try {
      await verifyConfirming();
      await settle();
    } finally {
      working = false;
      later();
    }
  };

  const unsubscribe = journal.store.subscribe(() => later());
  lifetime.onDispose(() => {
    unsubscribe();
    if (timer !== null) clock.clearTimeout(timer);
  });

  return {
    start() {
      later();
      return () => {
        lifetime.dispose();
      };
    },
  };
}