import { useSyncExternalStore } from 'react';
import { createRuntimeValueSlot, type RuntimeValueStore } from '@/kernel/client/runtime-slot';
import type { MarketTab } from './market-header';

export type MarketTabRuntime = RuntimeValueStore<MarketTab>;

const tabSlot = createRuntimeValueSlot<MarketTab>('installed');

export const createMarketTabRuntime = tabSlot.create;
export const installMarketTabRuntime = tabSlot.install;
export const subscribeMarketTab = (listener: () => void) => tabSlot.subscribe(listener);
export const marketTabValue = tabSlot.snapshot;
export const setMarketTab = (next: MarketTab) => tabSlot.set(next);

export function useMarketTab(): {
  readonly tab: MarketTab;
  readonly setTab: (next: MarketTab) => void;
} {
  return {
    tab: useSyncExternalStore(subscribeMarketTab, marketTabValue, marketTabValue),
    setTab: setMarketTab,
  };
}
