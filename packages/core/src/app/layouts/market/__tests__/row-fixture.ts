import { finalizeRow, type MarketRowSeed } from '../market-rows/market-row-finalize';
import type { MarketRow } from '../market-rows/market-row-types';

export function rowOf(seed: Partial<MarketRowSeed> & { readonly id: string }): MarketRow {
  const { id, titleKey = id, state = 'installed', ...rest } = seed;
  return finalizeRow({
    id,
    titleKey,
    state,
    ...rest,
  });
}
