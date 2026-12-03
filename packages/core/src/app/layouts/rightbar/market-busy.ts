import { useEffect } from 'react';

import { marketStore, useMarketStore, type MarketStore } from './market-store';

const channel: MarketStore = marketStore();
let live: ReadonlySet<string> = new Set();

export function marketBusyIds(): ReadonlySet<string> {
  return live;
}

export function publishMarketBusy(ids: readonly string[]): void {
  const next = new Set(ids);
  if (sameSet(live, next)) return;
  live = next;
  channel.notify();
}

export const subscribeMarketBusy = channel.subscribe;

export function useMarketBusy(): ReadonlySet<string> {
  return useMarketStore(channel, marketBusyIds);
}

export function usePublishMarketBusy(id: string | null): void {
  useEffect(() => {
    publishMarketBusy(id === null ? [] : [id]);
  }, [id]);
}

function sameSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false;
  for (const id of left) if (!right.has(id)) return false;
  return true;
}
