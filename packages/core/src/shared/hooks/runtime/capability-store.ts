import { CAPABILITY_ROUTE, type ApiResponse, type CapabilityPayload } from '@dsh-workbench/shared';

import { readCapabilityTransport } from '../data/fact-transports';
import { createRetrySchedule } from '../data/retry-schedule';
import { armTimer, cancelTimer, createListeners, createTimerSlot } from '@/kernel/client/store-kit';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { createCapabilityReadBook } from './capability-read-book';
import { systemTimers } from '@dsh-workbench/shared';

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
  dispose(): void;
}

const NO_PROBE: CapabilityProbeState = { checkedAt: null, checking: false, failed: false };

const REPROBE_MS = 3000;

const UNCHECKED_RETRY_MS: readonly number[] = [3000, 10000, 30000];

const FAILURE_RETRY_MS = 2000;

function sameNeeds(left: CapabilityPayload['needs'], right: CapabilityPayload['needs']): boolean {
  if (left.length !== right.length) return false;
  const keyOf = (need: CapabilityPayload['needs'][number]): string => need.id;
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
  const probeListeners = createListeners();
  const book = createCapabilityReadBook();
  const reprobeTimer = createTimerSlot();
  let current: CapabilityMap | null = null;
  const listeners = createListeners();

  function reprobe(): void {
    book.bumpEpoch();
    void read({ mode: 'force', silent: true });
  }

  function setProbe(next: CapabilityProbeState): void {
    if (next === probe) return;
    probe = next;
    probeListeners.notify();
  }

  const uncheckedRetry = createRetrySchedule(UNCHECKED_RETRY_MS, reprobe);

  const failureRetry = createRetrySchedule(
    [FAILURE_RETRY_MS, FAILURE_RETRY_MS, FAILURE_RETRY_MS],
    reprobe,
  );

  function clearUncheckedRetry(): void {
    uncheckedRetry.reset();
  }

  function clearFailureRetry(): void {
    failureRetry.reset();
  }

  function anyUnchecked(map: CapabilityMap | null): boolean {
    if (map === null) return false;
    return Object.values(map).some((payload) => payload.status === 'unchecked');
  }

  async function fetchAll(force: boolean): Promise<CapabilityMap | null> {
    const response = await request(CAPABILITY_ROUTE, force ? { force: 1 } : {}).catch(() => null);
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
    listeners.notify();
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

  function scheduleFailureRetry(): void {
    failureRetry.schedule();
  }

  function scheduleUncheckedRetry(): void {
    uncheckedRetry.schedule();
  }

  function read(readOptions: CapabilityReadOptions): Promise<void> {
    const force = readOptions.mode === 'force';
    const silent = readOptions.silent === true;
    const ticket = book.open(force);
    const shown = force && !silent;
    if (shown) beginProbe();
    if (shown) clearUncheckedRetry();
    if (shown) clearFailureRetry();

    return book.share(force, fetchAll)
      .then((result) => {
        if (!book.mayLand(ticket)) return;
        book.landed(ticket);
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
    cancelTimer(reprobeTimer, (handle) => systemTimers.clearTimeout(handle as unknown));
    armTimer(reprobeTimer, (fire, ms) => systemTimers.setTimeout(fire, ms), delayMs, reprobe);
  }

  function reset(): void {
    silentNextProbe = false;
    clearUncheckedRetry();
    clearFailureRetry();
    cancelTimer(reprobeTimer, (handle) => systemTimers.clearTimeout(handle as unknown));
    probing = 0;
    probe = NO_PROBE;
    current = null;
    book.reset();
    listeners.clear();
    probeListeners.clear();
  }

  return {
    getSnapshot: () => current,
    subscribe: listeners.subscribe,
    getProbeSnapshot: () => probe,
    subscribeProbe: probeListeners.subscribe,
    readCapabilities: read,
    invalidateCapabilities: () => {
      book.bumpEpoch();
    },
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
    dispose: reset,
  };
}

const slot = createRuntimeSlot(createCapabilityStore());

export function installCapabilityStore(store: CapabilityStore): void {
  slot.install(store);
}

export function currentCapabilityStore(): CapabilityStore {
  return slot.current();
}

export function readCapabilities(options: CapabilityReadOptions): Promise<void> {
  return slot.current().readCapabilities(options);
}

export function invalidateCapabilities(): void {
  slot.current().invalidateCapabilities();
}

export function markNextProbeSilent(): void {
  slot.current().markNextProbeSilent();
}

export function dropCapabilityConclusion(unit: string): void {
  slot.current().dropCapabilityConclusion(unit);
}

export function scheduleCapabilityReprobe(delayMs?: number): void {
  slot.current().scheduleCapabilityReprobe(delayMs);
}
