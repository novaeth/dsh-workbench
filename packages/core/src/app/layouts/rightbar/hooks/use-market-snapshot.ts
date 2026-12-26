import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ApiError } from '@dsh-workbench/shared';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketJournalSnapshot, MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { fetchMarketJournal } from '@/shared/hooks/data/market-queries';
import { useFactInvalidate, useFactRevision } from '@/shared/hooks/data/use-facts';
import type { ResourceState } from '@/shared/hooks/data/use-api-resource';
import { createMarketSnapshotStore, errorStateOf } from './market-snapshot-store';

export { marketSessionStartedAt } from './market-snapshot-store';

export function useMarketSnapshotRefresh(): () => void {
  const invalidate = useFactInvalidate();
  return useCallback(() => invalidate(MARKET_FACT), [invalidate]);
}

export function useMarketSnapshot(refreshToken: number): ResourceState<MarketSnapshot> {
  const [store] = useState(() => createMarketSnapshotStore());
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const token = useRef(refreshToken);
  useEffect(() => {
    if (token.current === refreshToken) return;
    token.current = refreshToken;
    store.refresh();
  }, [refreshToken, store]);
  return state;
}

export function useMarketJournal(refreshToken: number): ResourceState<MarketJournalSnapshot> {
  const revision = useFactRevision(MARKET_JOURNAL_FACT);
  const [state, setState] = useState<ResourceState<MarketJournalSnapshot>>({ phase: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    const fail = (error: ApiError): void => {
      if (!alive) return;
      setState((previous) => errorStateOf(previous, error));
    };
    const read = async (): Promise<void> => {
      try {
        const response = await fetchMarketJournal(controller.signal);
        if (!alive) return;
        if (response.ok) {
          setState({ phase: 'ready', value: response as unknown as MarketJournalSnapshot, at: Date.now() });
          return;
        }
        fail(response.error);
      } catch (error) {
        if (!alive || controller.signal.aborted) return;
        fail({ code: 'network', message: error instanceof Error ? error.message : String(error) });
      }
    };
    void read();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [refreshToken, revision]);

  return state;
}
