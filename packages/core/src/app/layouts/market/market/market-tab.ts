import { useSyncExternalStore } from 'react';
import { createStore } from '@/kernel/client/store-kit';
import type { MarketTab } from './market-header';

const store = createStore<MarketTab>('installed');

export function marketTabValue(): MarketTab {
  return store.snapshot();
}

export function subscribeMarketTab(listener: () => void): () => void {
  return store.subscribe(listener);
}

export function setMarketTab(next: MarketTab): void {
  store.set(next);
}

export function resetMarketTab(): void {
  setMarketTab('installed');
}

export function useMarketTab(): {
  readonly tab: MarketTab;
  readonly setTab: (next: MarketTab) => void;
} {
  return { tab: useSyncExternalStore(subscribeMarketTab, marketTabValue), setTab: setMarketTab };
}
