import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketJournal } from '@/shared/hooks/data/market-queries';
import { useFactInvalidate } from '@/shared/hooks/data/use-facts';
import { createFactBackedStore } from '@/shared/hooks/data/fact-store';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { errorStateOf } from '@/shared/hooks/data/resource-view';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { createMarketSnapshotStore } from './market-snapshot-store';

export { marketSessionStartedAt } from './market-snapshot-store';

export function useMarketSnapshotRefresh(): () => void {
  const invalidate = useFactInvalidate();
  return useCallback(() => invalidate(MARKET_FACT), [invalidate]);
}

interface RefreshableStore<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ResourceState<T>;
  refresh(): Promise<void>;
}

function useRefreshableStore<T>(store: RefreshableStore<T>, refreshToken: number): ResourceState<T> {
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

function createMarketJournalClientStore(): {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ResourceState<MarketJournalSnapshot>;
  refresh(): Promise<void>;
} {
  let state: ResourceState<MarketJournalSnapshot> = { phase: 'loading' };
  let controller: AbortController | null = null;
  let ticket = 0;
  let notify: () => void = () => {};
  const refresh = async (): Promise<boolean | void> => {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const id = (ticket += 1);
    try {
      const response = await fetchMarketJournal(current.signal);
      if (id !== ticket) return;
      if (response.ok) {
        state = { phase: 'ready', value: response as unknown as MarketJournalSnapshot, at: Date.now() };
        notify();
        return true;
      }
      state = errorStateOf(state, response.error);
      notify();
      return false;
    } catch (error) {
      if (id !== ticket || current.signal.aborted) return;
      state = errorStateOf(state, {
        code: 'network',
        message: error instanceof Error ? error.message : String(error),
      });
      notify();
      return false;
    }
  };
  const { store, notify: publish } = createFactBackedStore({
    subscribeFact: (listener) => subscribeFactRevision(MARKET_JOURNAL_FACT, listener),
    refresh,
    getSnapshot: () => state,
    onStop: () => {
      controller?.abort();
      controller = null;
      ticket += 1;
    },
  });
  notify = publish;
  return store;
}

export function useMarketJournal(refreshToken: number): ResourceState<MarketJournalSnapshot> {
  const [store] = useState(() => createMarketJournalClientStore());
  return useRefreshableStore(store, refreshToken);
}
