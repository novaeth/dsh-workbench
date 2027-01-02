import { describe, expect, it } from 'vitest';
import { MARKET_FACT, MARKET_JOURNAL_FACT, factOfRoute } from '@dsh-workbench/shared/contract/facts';
import { MARKET_JOURNAL_ROUTE, MARKET_SNAPSHOT_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { createMarketJournal } from '@/shared/api/host/market/market-journal';
import { emptyMarketFacts } from '@/shared/api/host/__tests__/market-facts-fixture';
import { marketSnapshotRoutes } from '../market-routes/market-snapshot-routes';

describe('market/snapshot 路由', () => {
  it('返回 journal 快照并带上 facts', async () => {
    const journal = createMarketJournal();
    journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    const route = marketSnapshotRoutes(journal, () => ({ ...emptyMarketFacts(), versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] }))[MARKET_SNAPSHOT_ROUTE];
    const snapshot = await route?.(new URLSearchParams());
    expect(snapshot).toMatchObject({ ok: true, revision: 1, activity: [{ requestId: 'r1' }], facts: { versions: [{ unit: 'a' }] } });
  });

  it('轻量 journal 路由只返回台账，不带 facts', async () => {
    const journal = createMarketJournal();
    journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    journal.write.activityProgress('r1', { kind: 'steps', done: 1, total: 3, stage: 'download', at: 11 });
    const route = marketSnapshotRoutes(journal, () => emptyMarketFacts())[MARKET_JOURNAL_ROUTE];
    const view = (await route?.(new URLSearchParams())) as Record<string, unknown> | undefined;

    expect(view).toMatchObject({ ok: true, activity: [{ requestId: 'r1', progress: { done: 1, total: 3 } }] });
    expect(view !== undefined && 'facts' in view).toBe(false);
  });

  it('快照与轻量台账各自映射到自己的事实', () => {
    expect(factOfRoute(MARKET_SNAPSHOT_ROUTE)).toBe(MARKET_FACT);
    expect(factOfRoute(MARKET_JOURNAL_ROUTE)).toBe(MARKET_JOURNAL_FACT);
  });
});
