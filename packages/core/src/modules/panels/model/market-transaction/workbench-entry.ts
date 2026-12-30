import type { MarketIndexEntry } from '@dsh-workbench/shared/contract/protocol/market-index';
import { MARKET_WORKBENCH_LABEL } from '@dsh-workbench/shared/contract/protocol/market-index';
import { marketEntryLabels } from '@dsh-workbench/shared/host-internal/supply';

export function workbenchEntryOf(entry: MarketIndexEntry): boolean {
  if (entry.metadata?.workbench === true) return true;
  const labels = marketEntryLabels(entry);
  if (labels.includes(MARKET_WORKBENCH_LABEL)) return true;
  return entry.metadata?.category === MARKET_WORKBENCH_LABEL && labels.length === 0;
}
