import { MARKET_JOURNAL_ROUTE, MARKET_SNAPSHOT_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { MarketJournal } from '@/shared/api/host/market/market-journal';

export function marketSnapshotRoutes(
  journal: Pick<MarketJournal, 'query' | 'store'>,
  facts: () => Promise<MarketSnapshotFacts> | MarketSnapshotFacts,
): RouteTable {
  return {
    [MARKET_SNAPSHOT_ROUTE]: async () => ({ ok: true, ...journal.query.snapshot(await facts()) }),
    [MARKET_JOURNAL_ROUTE]: async (search?: URLSearchParams) => ({
      ok: true,
      ...journal.query.journalSnapshot(undefined, search?.get('trace') === '1'),
    }),
  };
}
