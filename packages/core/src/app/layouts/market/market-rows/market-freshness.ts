import { useEffect, useRef } from 'react';
import { VERSION_CHECK_TTL_MS } from '@dsh-workbench/shared';
import type { Translate } from '@dsh-workbench/shared';

export const MARKET_STALE_MS = VERSION_CHECK_TTL_MS;

export function checkedAgoText(at: number, now: number, t: Translate): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return t('panels.market.justNow');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t('panels.market.minutesAgo', { n: String(minutes) });
  return t('panels.market.hoursAgo', { n: String(Math.floor(minutes / 60)) });
}

export function checkedAgo(at: number, t: Translate): string {
  return checkedAgoText(at, Date.now(), t);
}

export function shouldProbeOnEnter(input: {
  readonly checkedAt: number | null;
  readonly now: number;
  readonly staleMs: number;
}): boolean {
  if (input.checkedAt === null) return true;
  return input.now - input.checkedAt >= input.staleMs;
}


export function useProbeOnEnter(input: {
  readonly checkedAt: number | null;
  readonly forceProbe: (options?: { readonly silent?: boolean }) => void;
  readonly extra?: () => void;
  readonly enabled?: boolean;
}): void {
  const entered = useRef(false);
  const { checkedAt, forceProbe, extra, enabled = true } = input;
  useEffect(() => {
    if (!enabled || entered.current) return;
    entered.current = true;
    if (!shouldProbeOnEnter({ checkedAt, now: Date.now(), staleMs: MARKET_STALE_MS })) return;
    forceProbe({ silent: true });
    extra?.();
  }, [enabled, checkedAt, forceProbe, extra]);
}
