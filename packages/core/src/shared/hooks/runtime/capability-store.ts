import type { ApiResponse, CapabilityPayload } from '@dsh-workbench/shared';

import { readCapabilityTransport } from '../data/fact-transports';

export type CapabilityMap = Record<string, CapabilityPayload>;

export interface CapabilityProbeState {
  readonly checkedAt: number | null;
  readonly checking: boolean;
  readonly failed: boolean;
}

export type CapabilityReadMode = 'force' | 'cache';

export interface CapabilityReadOptions {
  readonly mode: CapabilityReadMode;
  readonly silent?: boolean;
}

export type CapabilityApiGet = (
  route: string,
  query?: Record<string, string | number | boolean | undefined>,
) => Promise<ApiResponse<{ units?: CapabilityPayload[] }>>;

export interface CapabilityStoreOptions {
  readonly apiGet?: CapabilityApiGet;
}

export interface CapabilityStore {
  getSnapshot(): CapabilityMap | null;
  subscribe(listener: () => void): () => void;
  getProbeSnapshot(): CapabilityProbeState;
  subscribeProbe(listener: () => void): () => void;
  readCapabilities(options: CapabilityReadOptions): Promise<void>;
  invalidateCapabilities(): void;
  markNextProbeSilent(): void;
  consumeNextProbeSilent(): boolean;
  dropCapabilityConclusion(unit: string): void;
  scheduleCapabilityReprobe(delayMs?: number): void;
  reset(): void;
}

const NO_PROBE: CapabilityProbeState = { checkedAt: null, checking: false, failed: false };

const REPROBE_MS = 3000;

const UNCHECKED_RETRY_MS: readonly number[] = [3000, 10000, 30000];

const FAILURE_RETRY_MS = 2000;

const FAILURE_MAX_RETRIES = 3;

function sameNeeds(left: CapabilityPayload['needs'], right: CapabilityPayload['needs']): boolean {
  if (left.length !== right.length) return false;
  const keyOf = (need: CapabilityPayload['needs'][number]): string => `${need.kind}:${need.name}`;
  const leftKeys = left.map(keyOf).sort();
  const rightKeys = right.map(keyOf).sort();
  return leftKeys.every((value, index) => value === rightKeys[index]);
}

function keepConclusion(previous: CapabilityMap | null, next: CapabilityMap): CapabilityMap {
  if (previous === null) return next;
  let merged: CapabilityMap | null = null;
  for (const [unit, payload] of Object.entries(next)) {
    const before = previous[unit];
    if (payload.status !== 'unchecked' || before === undefined || before.status === 'unchecked') continue;
    if (!sameNeeds(before.needs, payload.needs)) continue;
    merged ??= { ...next };
    merged[unit] = before;
  }
  return merged ?? next;
}

export function createCapabilityStore(options: CapabilityStoreOptions = {}): CapabilityStore {
  const request: CapabilityApiGet =
    options.apiGet ?? readCapabilityTransport;
  let silentNextProbe = false;
  let probe: CapabilityProbeState = NO_PROBE;
  let probing = 0;
  const probeListeners = new Set<() => void>();
  let shared: { readonly force: boolean; readonly epoch: number; readonly promise: Promise<CapabilityMap | null> } | null = null;
  let epoch = 0;
  let reprobe: ReturnType<typeof setTimeout> | undefined;
  let uncheckedTimer: ReturnType<typeof setTimeout> | undefined;
  let uncheckedAttempts = 0;
  let failureTimer: ReturnType<typeof setTimeout> | undefined;
  let failureAttempts = 0;
  let current: CapabilityMap | null = null;
  const listeners = new Set<() => void>();
  let readSeq = 0;
  let newestForceSeq = -1;
  let lastForceDone = 0;

  function bumpEpoch(): void {
    epoch += 1;
  }

  function setProbe(next: CapabilityProbeState): void {
    if (next === probe) return;
    probe = next;
    for (const listener of [...probeListeners]) listener();
  }

  function clearUncheckedRetry(): void {
    if (uncheckedTimer !== undefined) clearTimeout(uncheckedTimer);
    uncheckedTimer = undefined;
    uncheckedAttempts = 0;
  }

  function clearFailureRetry(): void {
    if (failureTimer !== undefined) clearTimeout(failureTimer);
    failureTimer = undefined;
    failureAttempts = 0;
  }

  function anyUnchecked(map: CapabilityMap | null): boolean {
    if (map === null) return false;
    return Object.values(map).some((payload) => payload.status === 'unchecked');
  }

  async function fetchAll(force: boolean): Promise<CapabilityMap | null> {
    const response = await request('capability', force ? { force: 1 } : {}).catch(() => null);
    if (response?.ok !== true || !Array.isArray(response.units)) return null;
    return Object.fromEntries(response.units.map((unit) => [unit.unit, unit]));
  }

  function setCapabilities(next: CapabilityMap | null, rechecked = false): void {
    if (next === null) {
      probing = 0;
      setProbe(NO_PROBE);
      clearUncheckedRetry();
      clearFailureRetry();
    } else if (rechecked) setProbe({ ...probe, checkedAt: Date.now() });
    if (next === current) return;
    current = next;
    for (const listener of [...listeners]) listener();
  }

  function beginProbe(): void {
    probing += 1;
    if (probing > 1) return;
    setProbe({ ...probe, checking: true });
  }

  function endProbe(): void {
    if (probing === 0) return;
    probing -= 1;
    if (probing > 0) return;
    setProbe({ ...probe, checking: false });
  }

  function publish(result: CapabilityMap | null, rechecked: boolean): boolean {
    if (result !== null) {
      setCapabilities(keepConclusion(current, result), rechecked);
      return true;
    }
    return false;
  }

  function share(
    force: boolean,
    load: (force: boolean) => Promise<CapabilityMap | null>,
  ): Promise<CapabilityMap | null> {
    const at = epoch;
    if (shared !== null && shared.force === force && shared.epoch === at) return shared.promise;
    const promise = load(force).finally(() => {
      if (shared?.promise === promise) shared = null;
    });
    shared = { force, epoch: at, promise };
    return promise;
  }

  function scheduleFailureRetry(): void {
    if (failureTimer !== undefined) return;
    if (failureAttempts >= FAILURE_MAX_RETRIES) return;
    failureTimer = setTimeout(() => {
      failureTimer = undefined;
      failureAttempts += 1;
      bumpEpoch();
      void read({ mode: 'force', silent: true });
    }, FAILURE_RETRY_MS);
  }

  function scheduleUncheckedRetry(): void {
    if (uncheckedTimer !== undefined) return;
    const delay = UNCHECKED_RETRY_MS[uncheckedAttempts];
    if (delay === undefined) return;
    uncheckedTimer = setTimeout(() => {
      uncheckedTimer = undefined;
      uncheckedAttempts += 1;
      bumpEpoch();
      void read({ mode: 'force', silent: true });
    }, delay);
  }

  function read(readOptions: CapabilityReadOptions): Promise<void> {
    const force = readOptions.mode === 'force';
    const silent = readOptions.silent === true;
    const at = epoch;
    const seq = (readSeq += 1);
    if (force) newestForceSeq = seq;
    const shown = force && !silent;
    if (shown) beginProbe();
    if (shown) clearUncheckedRetry();
    if (shown) clearFailureRetry();

    return share(force, fetchAll)
      .then((result) => {
        if (at !== epoch) return;
        if (!force && seq < newestForceSeq) return;
        if (!force && seq <= lastForceDone) return;
        if (force) lastForceDone = readSeq;
        publish(result, force);
        setProbe({ ...probe, failed: result === null });
        if (result === null) scheduleFailureRetry();
        else clearFailureRetry();
        if (anyUnchecked(current)) scheduleUncheckedRetry();
        else clearUncheckedRetry();
      })
      .finally(() => {
        if (shown) endProbe();
      });
  }

  function dropCapabilityConclusion(unit: string): void {
    if (current === null || current[unit] === undefined) return;
    const next = { ...current };
    delete next[unit];
    setCapabilities(next);
  }

  function scheduleCapabilityReprobe(delayMs: number = REPROBE_MS): void {
    if (reprobe !== undefined) clearTimeout(reprobe);
    reprobe = setTimeout(() => {
      reprobe = undefined;
      bumpEpoch();
      void read({ mode: 'force', silent: true });
    }, delayMs);
  }

  function reset(): void {
    silentNextProbe = false;
    clearUncheckedRetry();
    clearFailureRetry();
    if (reprobe !== undefined) clearTimeout(reprobe);
    reprobe = undefined;
    probing = 0;
    probe = NO_PROBE;
    current = null;
    shared = null;
    epoch += 1;
    readSeq = 0;
    newestForceSeq = -1;
    lastForceDone = 0;
    listeners.clear();
    probeListeners.clear();
  }

  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getProbeSnapshot: () => probe,
    subscribeProbe: (listener) => {
      probeListeners.add(listener);
      return () => {
        probeListeners.delete(listener);
      };
    },
    readCapabilities: read,
    invalidateCapabilities: bumpEpoch,
    markNextProbeSilent: () => {
      silentNextProbe = true;
    },
    consumeNextProbeSilent: () => {
      const silent = silentNextProbe;
      silentNextProbe = false;
      return silent;
    },
    dropCapabilityConclusion,
    scheduleCapabilityReprobe,
    reset,
  };
}

export const capabilityStore = createCapabilityStore();

export function readCapabilities(options: CapabilityReadOptions): Promise<void> {
  return capabilityStore.readCapabilities(options);
}

export function invalidateCapabilities(): void {
  capabilityStore.invalidateCapabilities();
}

export function markNextProbeSilent(): void {
  capabilityStore.markNextProbeSilent();
}

export function dropCapabilityConclusion(unit: string): void {
  capabilityStore.dropCapabilityConclusion(unit);
}

export function scheduleCapabilityReprobe(delayMs?: number): void {
  capabilityStore.scheduleCapabilityReprobe(delayMs);
}
