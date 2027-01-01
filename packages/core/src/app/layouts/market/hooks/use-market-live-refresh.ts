import { useEffect } from 'react';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import { browserTimers } from '@/kernel/client/store-kit';
import { subscribe, visible } from '@/kernel/client/visibility';
import { useFactInvalidate } from '@/shared/hooks/data/use-facts';
import { createMarketLiveRefresh } from '../market/market-live-refresh';

export function useMarketLiveRefresh(active: boolean): void {
  const invalidate = useFactInvalidate();
  useEffect(() => {
    const session = createMarketLiveRefresh({
      poll: () => {
        invalidate(MARKET_FACT);
        invalidate(MARKET_JOURNAL_FACT);
      },
      timers: browserTimers,
      visible,
      onVisibilityChange: subscribe,
    });
    session.setActive(active);
    return () => session.dispose();
  }, [active, invalidate]);
}
