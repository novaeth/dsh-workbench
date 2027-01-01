import { useEffect, useSyncExternalStore } from 'react';

import type { Pending } from '../market-rows/market-pending-rows';
import { createStore } from '@/kernel/client/store-kit';
import type { MarketFailure } from '../market-rows/market-row-types';

export interface MarketTransient {
  readonly pending: Pending | null;
  readonly setPending: (next: Pending | null) => void;
  readonly confirming: string | null;
  readonly setConfirming: (next: string | null) => void;
  readonly failed: MarketFailure | null;
  readonly setFailed: (next: MarketFailure | null) => void;
  readonly notice: string | null;
  readonly setNotice: (next: string | null) => void;
}

interface MarketTransientFacts {
  readonly pending: Pending | null;
  readonly confirming: string | null;
  readonly failed: MarketFailure | null;
  readonly notice: string | null;
}

const IDLE: MarketTransientFacts = {
  pending: null,
  confirming: null,
  failed: null,
  notice: null,
};

function sameFacts(left: MarketTransientFacts, right: MarketTransientFacts): boolean {
  return (
    left.pending === right.pending &&
    left.confirming === right.confirming &&
    left.failed === right.failed &&
    left.notice === right.notice
  );
}

const store = createStore<MarketTransientFacts>(IDLE, sameFacts);

export function marketTransientFacts(): MarketTransientFacts {
  return store.snapshot();
}

export function subscribeMarketTransient(listener: () => void): () => void {
  return store.subscribe(listener);
}

export function resetMarketTransient(): void {
  store.set(IDLE);
}

function setterOf<K extends keyof MarketTransientFacts>(key: K): (next: MarketTransientFacts[K]) => void {
  return (next) => {
    store.set({ ...store.snapshot(), [key]: next });
  };
}

export const setMarketPending = setterOf('pending');

export const setMarketConfirming = setterOf('confirming');

export const setMarketFailed = setterOf('failed');

export const setMarketNotice = setterOf('notice');

export function useMarketTransient(input: {
  readonly onPending?: ((pending: boolean) => void) | undefined;
}): MarketTransient {
  const { onPending } = input;
  const live = useSyncExternalStore(subscribeMarketTransient, marketTransientFacts);

  useEffect(() => {
    onPending?.(live.pending !== null);
    return () => onPending?.(false);
  }, [live.pending, onPending]);

  return {
    pending: live.pending,
    setPending: setMarketPending,
    confirming: live.confirming,
    setConfirming: setMarketConfirming,
    failed: live.failed,
    setFailed: setMarketFailed,
    notice: live.notice,
    setNotice: setMarketNotice,
  };
}
