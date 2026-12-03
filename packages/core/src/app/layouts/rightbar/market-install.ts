import { useEffect, useSyncExternalStore } from 'react';
import { subscribeSet } from './market-subscription';

export interface MarketInstallState {
  readonly installing: boolean;
  readonly applied: ReadonlySet<string>;
}

const NO_UNITS: ReadonlySet<string> = new Set();
const IDLE: MarketInstallState = { installing: false, applied: NO_UNITS };

const tokens = new Set<string>();
const applied = new Map<string, number>();
const listeners = new Set<() => void>();
let snapshot: MarketInstallState = IDLE;

function sameUnits(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false;
  for (const unit of left) if (!right.has(unit)) return false;
  return true;
}

function refresh(_now: number): void {
  const next: MarketInstallState =
    tokens.size === 0 && applied.size === 0
      ? IDLE
      : { installing: tokens.size > 0, applied: applied.size === 0 ? NO_UNITS : new Set(applied.keys()) };
  if (next.installing !== snapshot.installing || !sameUnits(next.applied, snapshot.applied)) {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  }
}

export function marketInstallState(): MarketInstallState {
  return snapshot;
}

export function subscribeMarketInstall(listener: () => void): () => void {
  return subscribeSet(listeners, listener);
}

export function publishMarketInstalling(token: string, active: boolean): void {
  if (active) tokens.add(token);
  else tokens.delete(token);
  refresh(Date.now());
}

export function publishMarketApplied(units: readonly string[]): void {
  const now = Date.now();
  for (const unit of new Set(units)) {
    if (unit !== '' && !applied.has(unit)) applied.set(unit, now);
  }
  refresh(now);
}

export function clearMarketApplied(units: readonly string[]): void {
  for (const unit of new Set(units)) applied.delete(unit);
  refresh(Date.now());
}

export function clearedAppliedOf(
  applied: Iterable<string>,
  visible: Iterable<string>,
): string[] {
  const seen = new Set(visible);
  return [...applied].filter((unit) => seen.has(unit));
}

export function useClearMarketAppliedFrom(
  rows: readonly { readonly id: string }[],
  modules: readonly { readonly unit: string }[],
  listed: ReadonlySet<string>,
  capabilities: Readonly<Record<string, unknown>> | null,
): void {
  useClearMarketApplied([
    ...rows.map((row) => row.id),
    ...modules
      .filter((one) => listed.has(one.unit) || capabilities?.[one.unit] !== undefined)
      .map((one) => one.unit),
  ]);
}

export function useClearMarketApplied(units: readonly string[]): void {
  const install = useMarketInstallState();
  const unitKey = [...new Set(units)].sort().join('|');
  const appliedKey = [...install.applied].sort().join('|');
  useEffect(() => {
    if (unitKey === '' || appliedKey === '') return;
    const clear = clearedAppliedOf(appliedKey.split('|'), unitKey.split('|'));
    if (clear.length > 0) clearMarketApplied(clear);
  }, [unitKey, appliedKey]);
}

export function resetMarketInstall(): void {
  tokens.clear();
  applied.clear();
  snapshot = IDLE;
  for (const listener of [...listeners]) listener();
}

export function useMarketInstallState(): MarketInstallState {
  return useSyncExternalStore(subscribeMarketInstall, marketInstallState);
}

export function usePublishMarketInstalling(token: string, active: boolean): void {
  useEffect(() => {
    publishMarketInstalling(token, active);
    return () => publishMarketInstalling(token, false);
  }, [token, active]);
}
