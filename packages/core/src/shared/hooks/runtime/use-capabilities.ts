import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { CapabilityPayload } from '@dsh-workbench/shared';
import { CAPABILITY_FACT } from '@dsh-workbench/shared/contract/facts';
import { apiGet } from '@dsh-workbench/shared';

import { useFactRevision } from '../data/use-facts';

export function shouldForce(refreshToken: number, previousToken: number): boolean {
  return refreshToken !== previousToken;
}

export type CapabilityMap = Record<string, CapabilityPayload>;

export interface CapabilityProbeState {
  readonly checkedAt: number | null;
  readonly checking: boolean;
  readonly failed: boolean;
}

const NO_PROBE: CapabilityProbeState = { checkedAt: null, checking: false, failed: false };

let silentNextProbe = false;

export function markNextProbeSilent(): void {
  silentNextProbe = true;
}

let probe: CapabilityProbeState = NO_PROBE;

let probing = 0;

const probeListeners = new Set<() => void>();

export function probeValue(): CapabilityProbeState {
  return probe;
}

export function subscribeProbe(listener: () => void): () => void {
  probeListeners.add(listener);
  return () => {
    probeListeners.delete(listener);
  };
}

function setProbe(next: CapabilityProbeState): void {
  if (next === probe) return;
  probe = next;
  for (const listener of [...probeListeners]) listener();
}

export { CAPABILITY_FACT };

let shared: { readonly force: boolean; readonly epoch: number; readonly promise: Promise<CapabilityMap | null> } | null = null;

let epoch = 0;

export function bumpCapabilityEpoch(): void {
  epoch += 1;
}

const REPROBE_MS = 3000;

let reprobe: ReturnType<typeof setTimeout> | undefined;

export function scheduleCapabilityReprobe(delayMs: number = REPROBE_MS): void {
  if (reprobe !== undefined) clearTimeout(reprobe);
  reprobe = setTimeout(() => {
    reprobe = undefined;
    bumpCapabilityEpoch();
    void runCapabilityRead({ force: true, silent: true });
  }, delayMs);
}

const UNCHECKED_RETRY_MS: readonly number[] = [3000, 10000, 30000];

const FAILURE_RETRY_MS = 2000;

const FAILURE_MAX_RETRIES = 3;

let uncheckedTimer: ReturnType<typeof setTimeout> | undefined;

let uncheckedAttempts = 0;

let failureTimer: ReturnType<typeof setTimeout> | undefined;

let failureAttempts = 0;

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

function scheduleFailureRetry(): void {
  if (failureTimer !== undefined) return;
  if (failureAttempts >= FAILURE_MAX_RETRIES) return;
  failureTimer = setTimeout(() => {
    failureTimer = undefined;
    failureAttempts += 1;
    bumpCapabilityEpoch();
    void runCapabilityRead({ force: true, silent: true });
  }, FAILURE_RETRY_MS);
}

function anyUnchecked(map: CapabilityMap | null): boolean {
  if (map === null) return false;
  return Object.values(map).some((payload) => payload.status === 'unchecked');
}

function scheduleUncheckedRetry(): void {
  if (uncheckedTimer !== undefined) return;
  const delay = UNCHECKED_RETRY_MS[uncheckedAttempts];
  if (delay === undefined) return;
  uncheckedTimer = setTimeout(() => {
    uncheckedTimer = undefined;
    uncheckedAttempts += 1;
    bumpCapabilityEpoch();
    void runCapabilityRead({ force: true, silent: true });
  }, delay);
}

let current: CapabilityMap | null = null;

const listeners = new Set<() => void>();

export function capabilityValue(): CapabilityMap | null {
  return current;
}

export function subscribeCapabilities(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setCapabilities(next: CapabilityMap | null, rechecked = false): void {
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

export function beginProbe(): void {
  probing += 1;
  if (probing > 1) return;
  setProbe({ ...probe, checking: true });
}

export function endProbe(): void {
  if (probing === 0) return;
  probing -= 1;
  if (probing > 0) return;
  setProbe({ ...probe, checking: false });
}

async function fetchAll(force: boolean): Promise<CapabilityMap | null> {
  const response = await apiGet<{ units?: CapabilityPayload[] }>(
    'capability',
    force ? { force: 1 } : {},
  ).catch(() => null);
  if (response?.ok !== true || !Array.isArray(response.units)) return null;
  return Object.fromEntries(response.units.map((unit) => [unit.unit, unit]));
}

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

export function dropConclusion(unit: string): void {
  const current = capabilityValue();
  if (current === null || current[unit] === undefined) return;
  const next = { ...current };
  delete next[unit];
  setCapabilities(next);
}

export function publishCapability(result: CapabilityMap | null, rechecked = false): boolean {
  if (result !== null) {
    setCapabilities(keepConclusion(capabilityValue(), result), rechecked);
    return true;
  }
  return false;
}

export function shareCapabilityFetch(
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

let readSeq = 0;

let newestForceSeq = -1;

let lastForceDone = 0;

export function runCapabilityRead(options: {
  readonly force: boolean;
  readonly silent?: boolean;
  readonly load?: (force: boolean) => Promise<CapabilityMap | null>;
}): Promise<void> {
  const { force, silent = false, load = fetchAll } = options;
  const at = epoch;
  const seq = (readSeq += 1);
  if (force) newestForceSeq = seq;
  const shown = force && !silent;
  if (shown) beginProbe();
  if (shown) clearUncheckedRetry();
  if (shown) clearFailureRetry();

  return shareCapabilityFetch(force, load)
    .then((result) => {
      if (at !== epoch) return;
      if (!force && seq < newestForceSeq) return;
      if (!force && seq <= lastForceDone) return;
      if (force) lastForceDone = readSeq;
      publishCapability(result, force);
      setProbe({ ...probe, failed: result === null });
      if (result === null) scheduleFailureRetry();
      else clearFailureRetry();
      if (anyUnchecked(capabilityValue())) scheduleUncheckedRetry();
      else clearUncheckedRetry();
    })
    .finally(() => {
      if (shown) endProbe();
    });
}

export function useCapabilities(refreshToken: number, reloadToken = 0): CapabilityMap | null {
  const value = useSyncExternalStore(subscribeCapabilities, capabilityValue);
  const previous = useRef(refreshToken);
  const factRev = useFactRevision(CAPABILITY_FACT);

  useEffect(() => {
    const force = shouldForce(refreshToken, previous.current);
    previous.current = refreshToken;
    const silent = silentNextProbe;
    silentNextProbe = false;

    void runCapabilityRead({ force, silent });

  }, [refreshToken, factRev, reloadToken]);

  return value;
}

export function useCapabilityProbe(): CapabilityProbeState {
  return useSyncExternalStore(subscribeProbe, probeValue);
}
