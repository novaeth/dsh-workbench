import { MARKET_JOURNAL_ROUTE, MARKET_SNAPSHOT_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { RouteTable } from '@dsh-workbench/shared/host-internal';
import type { MarketSnapshotFace } from '@/shared/api/host/market/market-journal';

export function marketSnapshotRoutes(
  journal: MarketSnapshotFace,
  facts: () => Promise<MarketSnapshotFacts> | MarketSnapshotFacts,
): RouteTable {
  return {
    [MARKET_SNAPSHOT_ROUTE]: async () => ({ ok: true, ...journal.snapshot(await facts()) }),
    [MARKET_JOURNAL_ROUTE]: async (search?: URLSearchParams) => ({
      ok: true,
      ...journal.journalSnapshot(undefined, search?.get('trace') === '1'),
    }),
  };
}
