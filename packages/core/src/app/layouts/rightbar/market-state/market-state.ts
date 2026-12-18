import type { MarketState } from '../market-rows/market-row-types';

export function isOnMachine(state: MarketState): boolean {
  return (
    state === 'installed' ||
    state === 'outdated' ||
    state === 'needs-update' ||
    state === 'older-on-disk' ||
    state === 'pending-restart' ||
    state === 'inactive' ||
    state === 'unusable' ||
    state === 'broken' ||
    state === 'unsupported' ||
    state === 'pending-followup' ||
    state === 'blocked'
  );
}
