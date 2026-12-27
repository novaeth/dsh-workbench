import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketJournal } from '@/shared/hooks/data/market-queries';
import { useFactInvalidate } from '@/shared/hooks/data/use-facts';
import { createFactBackedStore, type FactBackedStore } from '@/shared/hooks/data/fact-store';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { errorStateOf } from '@/shared/hooks/data/resource-view';
import { createLatestRead } from '@/shared/hooks/data/read-request';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { createMarketSnapshotStore } from './market-snapshot-store';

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
  let state: ResourceState<MarketJournalSnapshot> = { phase: 'loading' };
  let notify: () => void = () => {};
  const latest = createLatestRead<MarketJournalSnapshot>();
  const refresh = async (): Promise<boolean | void> => {
    const outcome = await latest.run(fetchMarketJournal);
    if (outcome.kind === 'ok') {
      state = { phase: 'ready', value: outcome.value, at: Date.now() };
      notify();
      return true;
    }
    if (outcome.kind === 'error') {
      state = errorStateOf(state, outcome.error);
      notify();
      return false;
    }
    return undefined;
  };
  const { store, notify: publish } = createFactBackedStore({
    subscribeFact: (listener) => subscribeFactRevision(MARKET_JOURNAL_FACT, listener),
    refresh,
    getSnapshot: () => state,
    onStop: () => {
      latest.cancel();
    },
  });
  notify = publish;
  return store;
}

export function useMarketJournal(refreshToken: number): ResourceState<MarketJournalSnapshot> {
  const [store] = useState(() => createMarketJournalClientStore());
  return useRefreshableStore(store, refreshToken);
}
