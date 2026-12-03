import { describe, expect, it } from 'vitest';
import { MARKET_FACT, factOfRoute } from '@dsh-workbench/shared/contract/facts';
import { MARKET_SNAPSHOT_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { emptyMarketFacts, MarketJournal } from '@/shared/api/host/market-journal';
import { marketSnapshotRoutes } from '../market-snapshot-routes';

describe('market/snapshot 路由', () => {
  it('返回 journal 快照并带上 facts', async () => {
    const journal = new MarketJournal();
    journal.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    const route = marketSnapshotRoutes(journal, () => ({ ...emptyMarketFacts(), versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] }))[MARKET_SNAPSHOT_ROUTE];
    const snapshot = await route?.(new URLSearchParams());
    expect(snapshot).toMatchObject({ ok: true, revision: 1, activity: [{ requestId: 'r1' }], facts: { versions: [{ unit: 'a' }] } });
  });

  it('快照路由映射到 market fact', () => {
    expect(factOfRoute(MARKET_SNAPSHOT_ROUTE)).toBe(MARKET_FACT);
  });
});
