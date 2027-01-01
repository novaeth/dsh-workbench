import { useEffect } from 'react';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import { browserTimers } from '@/kernel/client/store-kit';
import { useFactInvalidate } from '@/shared/hooks/data/use-facts';
import { createMarketLiveRefresh } from '../market/market-live-refresh';

function documentVisible(): boolean {
  return typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
}

function subscribeVisibility(listener: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

export function useMarketLiveRefresh(active: boolean): void {
  const invalidate = useFactInvalidate();
  useEffect(() => {
    const session = createMarketLiveRefresh({
      poll: () => {
        invalidate(MARKET_FACT);
        invalidate(MARKET_JOURNAL_FACT);
      },
      timers: browserTimers,
      visible: documentVisible,
      onVisibilityChange: subscribeVisibility,
    });
    session.setActive(active);
    return () => session.dispose();
  }, [active, invalidate]);
}
