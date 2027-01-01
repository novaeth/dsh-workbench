import { useEffect, useSyncExternalStore } from 'react';

import type { Pending } from '../market-rows/market-pending-rows';
import { createStore } from '@/kernel/client/store-kit';
import { bindRuntimeSlot } from '@/kernel/client/runtime-slot';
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

export interface MarketTransientFacts {
  readonly pending: Pending | null;
  readonly confirming: string | null;
  readonly failed: MarketFailure | null;
  readonly notice: string | null;
}

export interface MarketTransientRuntime {
  facts(): MarketTransientFacts;
  subscribe(listener: () => void): () => void;
  setPending(next: Pending | null): void;
  setConfirming(next: string | null): void;
  setFailed(next: MarketFailure | null): void;
  setNotice(next: string | null): void;
  dispose(): void;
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

export function createMarketTransientRuntime(): MarketTransientRuntime {
  const store = createStore<MarketTransientFacts>(IDLE, sameFacts);
  const setterOf = <K extends keyof MarketTransientFacts>(
    key: K,
  ): ((next: MarketTransientFacts[K]) => void) => {
    return (next) => {
      store.set({ ...store.snapshot(), [key]: next });
    };
  };
  return {
    facts: () => store.snapshot(),
    subscribe: (listener) => store.subscribe(listener),
    setPending: setterOf('pending'),
    setConfirming: setterOf('confirming'),
    setFailed: setterOf('failed'),
    setNotice: setterOf('notice'),
    dispose: () => store.set(IDLE),
  };
}

const slot = bindRuntimeSlot(createMarketTransientRuntime());

export const installMarketTransientRuntime = slot.install;
export const marketTransientFacts = slot.methods.facts;
export const subscribeMarketTransient = slot.methods.subscribe;
export const setMarketPending = slot.methods.setPending;
export const setMarketConfirming = slot.methods.setConfirming;
export const setMarketFailed = slot.methods.setFailed;
export const setMarketNotice = slot.methods.setNotice;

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
