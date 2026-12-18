import { useEffect, useRef } from 'react';
import type { MarketDisplayState } from '../market-rows/market-display';

export function useMarketReadRequest(
  display: MarketDisplayState,
  onChanged: (options?: { readonly force?: boolean }) => void,
): void {
  const requested = useRef('');
  useEffect(() => {
    const request = display.readRequest;
    if (request === null) return;
    const key = `${display.epoch}:${request.reason}:${JSON.stringify(request.scope)}`;
    if (requested.current === key) return;
    requested.current = key;
    onChanged({ force: true });
  }, [display.readRequest, display.epoch, display.revision, onChanged]);
}
