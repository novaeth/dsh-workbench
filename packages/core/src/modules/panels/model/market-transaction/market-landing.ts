import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import { isNewerVersion, now, sharedNameOfTarget } from '@dsh-workbench/shared/host';
import { SELF_UPDATE_QUEUED_TTL_MS } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type {
  ActivityEntry,
  ActivityOutcome,
  LandingKind,
  MarketSnapshotFacts,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { LandingRead, MarketJournal } from '@/shared/api/host/market/market-journal';

function unitOf(target: string): string | undefined {
  return target.startsWith('unit:') ? target.slice('unit:'.length) : undefined;
}

function pluginOf(target: string): string | undefined {
  return target.startsWith('plugin:') ? target.slice('plugin:'.length) : undefined;
}

function versionCaughtUp(installed: string, latest: string): boolean {
  return !isNewerVersion(latest, installed);
}

const FACTS_TIMEOUT_MS = 30_000;
const VERIFY_TIMEOUT_MS = FACTS_TIMEOUT_MS + 15_000;

type VerifyResult = readonly { readonly target: string; readonly installed: boolean }[];

interface PendingRead<T> {
  readonly promise: Promise<T>;
  readonly controller: AbortController;
}

function withTimeout<T>(work: Promise<T>, ms: number, controller: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      controller.abort();
      reject(new Error('market read timeout'));
    }, ms);
    work.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        globalThis.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function completePending<T>(created: PendingRead<T>, release: () => void): void {
  created.promise.then(release, release);
}

function installedVersionOf(facts: MarketSnapshotFacts, target: string): string | undefined {
  if (!target.startsWith('unit:')) return undefined;
  const unit = target.slice('unit:'.length);
  return facts.versions.find((one) => one.unit === unit)?.installed;
}

function sharedNameOf(target: string): string | undefined {
  return sharedNameOfTarget(target);
}

function sharedLandedOf(facts: MarketSnapshotFacts, target: string): boolean {
  const name = sharedNameOf(target);
  if (name === undefined || name === '') return false;
  if (facts.capabilities === null) return false;
  for (const capability of Object.values(facts.capabilities)) {
    for (const need of capability.needs) {
      if (need.name === name && need.status !== 'ok') return false;
    }
  }
  for (const plugin of facts.plugins) {
    if (plugin.name !== name && plugin.pkg !== name) continue;
    if (plugin.broken === true) return false;
    if (plugin.installed !== undefined && plugin.latest !== undefined && isNewerVersion(plugin.latest, plugin.installed)) {
      return false;
    }
  }
  return true;
}

export function landsImmediately(kind: LandingKind): boolean {
  return kind === 'none' || kind === 'migration';
}

export function marketLandedOf(entry: ActivityEntry, facts: MarketSnapshotFacts): boolean {
  const unit = unitOf(entry.target);
  const plugin = pluginOf(entry.target);
  if (landsImmediately(entry.landing)) return true;
  if (entry.landing === 'shared' || entry.landing === 'dependency') return sharedLandedOf(facts, entry.target);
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
  const submittedAt = self.at === undefined ? Number.NaN : dayjs(self.at).valueOf();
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

export function createMarketLanding(
  journal: MarketJournal,
  facts: (signal?: AbortSignal) => Promise<MarketSnapshotFacts> | MarketSnapshotFacts,
  verify?: (targets: readonly string[], signal?: AbortSignal) => Promise<VerifyResult>,
): MarketLanding {
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let stopped = false;
  let working = false;
  const verifyAttempts = new Map<string, number>();
  let factsRead: PendingRead<MarketSnapshotFacts> | null = null;
  let verifyRead: (PendingRead<VerifyResult> & { readonly targets: readonly string[] }) | null = null;

  const readFacts = async (): Promise<MarketSnapshotFacts> => {
    const pending = factsRead;
    if (pending !== null) return withTimeout(pending.promise, FACTS_TIMEOUT_MS, pending.controller);
    const controller = new AbortController();
    const created: PendingRead<MarketSnapshotFacts> = {
      promise: Promise.resolve().then(() => facts(controller.signal)),
      controller,
    };
    factsRead = created;
    completePending(created, () => {
      if (factsRead === created) factsRead = null;
    });
    return withTimeout(created.promise, FACTS_TIMEOUT_MS, controller);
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
        return withTimeout(pending.promise, VERIFY_TIMEOUT_MS, pending.controller);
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
    return withTimeout(created.promise, VERIFY_TIMEOUT_MS, controller);
  };

  let deadline = 0;
  const later = (): void => {
    if (stopped) return;
    const wait = journal.landingWaitMs(undefined, verify !== undefined);
    if (!Number.isFinite(wait)) return;
    const next = now() + Math.max(0, wait);
    if (timer !== null && deadline <= next) return;
    if (timer !== null) globalThis.clearTimeout(timer);
    deadline = next;
    timer = globalThis.setTimeout(
      () => {
        timer = null;
        deadline = 0;
        void tick();
      },
      Math.max(0, next - now()),
    );
  };

  const settle = async (): Promise<void> => {
    journal.exhaust();
    const reads: readonly LandingRead[] = journal.beginLandingReads();
    if (reads.length === 0) return;
    let current: MarketSnapshotFacts;
    try {
      current = await readFacts();
    } catch (error) {
      console.warn('[dsh-workbench] market landing read failed', error);
      journal.retryLandingReads(reads);
      return;
    }
    const failed: LandingRead[] = [];
    const rest: LandingRead[] = [];
    const at = now();
    for (const read of reads) {
      const entry = journal.activityOf(read.requestId);
      if (entry !== undefined && entry.landing === 'workbench') {
        const decision = workbenchDecisionOf(entry, current, at);
        if (decision.kind === 'wait') {
          journal.retryLandingReads([read], at);
          continue;
        }
        const finish = (settle: () => void): void => {
          settle();
          journal.completeLandingReads([read], () => false, at);
        };
        if (decision.kind === 'missing') {
          finish(() => journal.failActivity(read.requestId, { code: 'workbench-missing' }));
          continue;
        }
        if (decision.kind === 'succeed' && decision.outcome !== undefined) {
          const outcome = decision.outcome;
          finish(() => journal.setOutcome(read.requestId, { outcome, terminal: true }));
          continue;
        }
        if (decision.kind === 'fail' && decision.code !== undefined) {
          const code = decision.code;
          finish(() => journal.failActivity(read.requestId, { code, detail: decision.detail }));
          continue;
        }
      }
      if (entry !== undefined && marketLandingFailureOf(entry, current) !== undefined) failed.push(read);
      else rest.push(read);
    }
    if (failed.length > 0) journal.failLandingReads(failed, 'unknown');
    if (rest.length > 0) journal.completeLandingReads(rest, (entry) => marketLandedOf(entry, current));
  };

  const verifyConfirming = async (): Promise<void> => {
    if (verify === undefined) return;
    const pending = journal.confirmationTargets();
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
      console.warn('[dsh-workbench] market verification failed', error);
      const readId = randomUUID();
      journal.readStart({ readId, purpose: 'verification', scope: { mode: 'targets', targets: pending } });
      journal.readFailed(readId, 'unknown');
      return;
    }
    const returned = new Set(result.map((one) => one.target));
    for (const one of result) {
      const readId = randomUUID();
      journal.readStart({ readId, purpose: 'verification', scope: { mode: 'targets', targets: [one.target] } });
      const confirmed = journal.confirmTarget(
        one.target,
        one.installed,
        installedVersionOf(current, one.target),
      );
      journal.readComplete(readId, confirmed ? (one.installed ? 'confirmed' : 'not-installed') : 'unchecked');
      if (confirmed) {
        verifyAttempts.delete(one.target);
        continue;
      }
      const attempts = (verifyAttempts.get(one.target) ?? 0) + 1;
      verifyAttempts.set(one.target, attempts);
      if (attempts >= 20) journal.unconfirm(one.target);
    }
    for (const target of pending) {
      if (returned.has(target)) continue;
      const attempts = (verifyAttempts.get(target) ?? 0) + 1;
      verifyAttempts.set(target, attempts);
      if (attempts >= 20) journal.unconfirm(target);
    }
  };

  const tick = async (): Promise<void> => {
    if (stopped || working) return;
    working = true;
    try {
      await verifyConfirming();
      await settle();
    } finally {
      working = false;
      later();
    }
  };

  const unsubscribe = journal.subscribe(() => later());

  return {
    start() {
      later();
      return () => {
        stopped = true;
        unsubscribe();
        if (timer !== null) globalThis.clearTimeout(timer);
      };
    },
  };
}
