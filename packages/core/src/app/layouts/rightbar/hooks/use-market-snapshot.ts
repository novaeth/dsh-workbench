import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketJournal } from '@/shared/hooks/data/market-queries';
import { useFactInvalidate } from '@/shared/hooks/data/use-facts';
import type { FactBackedStore } from '@/shared/hooks/data/fact-store';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { createResourceStore } from '@/shared/hooks/data/resource-store';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { createMarketSnapshotStore, MARKET_READ_POLICY } from './market-snapshot-store';

export { marketSessionStartedAt } from './market-snapshot-store';

export function useMarketSnapshotRefresh(): () => void {
  const invalidate = useFactInvalidate();
  return useCallback(() => invalidate(MARKET_FACT), [invalidate]);
}

function useRefreshableStore<T>(
  store: FactBackedStore<ResourceState<T>>,
  refreshToken: number,
): ResourceState<T> {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const token = useRef(refreshToken);
  useEffect(() => {
    if (token.current === refreshToken) return;
    token.current = refreshToken;
    store.refresh();
  }, [refreshToken, store]);
  return state;
}

export function useMarketSnapshot(refreshToken: number): ResourceState<MarketSnapshot> {
  const [store] = useState(() => createMarketSnapshotStore());
  return useRefreshableStore(store, refreshToken);
}

function createMarketJournalClientStore(): FactBackedStore<ResourceState<MarketJournalSnapshot>> {
  return createResourceStore<MarketJournalSnapshot>({
    read: fetchMarketJournal,
    subscribeFact: (listener) => subscribeFactRevision(MARKET_JOURNAL_FACT, listener),
    ...MARKET_READ_POLICY,
  });
}

export function useMarketJournal(refreshToken: number): ResourceState<MarketJournalSnapshot> {
  const [store] = useState(() => createMarketJournalClientStore());
  return useRefreshableStore(store, refreshToken);
}
