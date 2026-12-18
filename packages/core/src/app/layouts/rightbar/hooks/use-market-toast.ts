import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { ToastItem } from '../market-state/market-toast';
import {
  dequeueMarketToast,
  marketActionRuntime,
  marketToasts,
  pushMarketToast,
  subscribeMarketToasts,
} from '../market-state/market-action-runtime';

export function useMarketToasts(): {
  readonly toasts: readonly ToastItem[];
  readonly notify: (text: string) => void;
  readonly done: () => void;
} {
  const toasts = useSyncExternalStore(subscribeMarketToasts, marketToasts);
  useEffect(() => {
    marketActionRuntime()?.reconcile();
  }, []);
  const notify = useCallback((text: string): void => {
    pushMarketToast(text);
  }, []);
  const done = useCallback((): void => {
    dequeueMarketToast();
  }, []);
  return { toasts, notify, done };
}
