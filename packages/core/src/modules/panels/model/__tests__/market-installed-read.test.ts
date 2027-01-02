import { describe, expect, it } from 'vitest';
import { MARKET_INSTALLED_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-index';
import { createMarketJournal } from '@/shared/api/host/market/market-journal';
import { emptyMarketFacts } from '@/shared/api/host/__tests__/market-facts-fixture';
import { marketInstalledRoutes } from '../market-transaction/market-installed';

describe('全局已装读也进宿主 journal', () => {
  it('读开始/完成各记一条，scope 是 all', async () => {
    const journal = createMarketJournal();
    const route = marketInstalledRoutes(
      {
        refresh: async () => undefined,
        read: async () => ({ modules: [] }),
      },
      journal.reads,
    )[MARKET_INSTALLED_ROUTE];
    await route?.(new URLSearchParams());
    const snapshot = journal.query.snapshot(emptyMarketFacts());
    expect(snapshot.reads[0]).toMatchObject({
      purpose: 'global',
      scope: { mode: 'all' },
      status: 'completed',
      outcome: 'concluded',
    });
    expect(snapshot.reads[0]?.concludedAt).toBeTypeOf('number');
  });

  it('全局读只记自己，等落地的写交给落地调度单独确认', async () => {
    const journal = createMarketJournal();
    journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: 10 });
    journal.write.landing('r1');
    const route = marketInstalledRoutes(
      {
        refresh: async () => undefined,
        read: async () => ({ modules: [{ pkg: 'pkg-a', unit: 'a', version: '1.0.0', sourceId: 's1', sourceLabel: 's', source: { type: 'npm' } }] }),
      },
      journal.reads,
    )[MARKET_INSTALLED_ROUTE];
    await route?.(new URLSearchParams());
    const snapshot = journal.query.snapshot(emptyMarketFacts());
    expect(snapshot.reads.filter((read) => read.purpose === 'landing')).toHaveLength(0);
    expect(snapshot.activity[0]).toMatchObject({ status: 'awaiting-landing' });
  });

  it('读抛错记 failed + probe-error', async () => {
    const journal = createMarketJournal();
    const route = marketInstalledRoutes(
      {
        refresh: async () => undefined,
        read: async () => {
          throw new Error('probe');
        },
      },
      journal.reads,
    )[MARKET_INSTALLED_ROUTE];
    await expect(route?.(new URLSearchParams())).rejects.toThrow('probe');
    expect(journal.query.snapshot(emptyMarketFacts()).reads[0]).toMatchObject({
      purpose: 'global',
      status: 'failed',
      reason: 'probe-error',
    });
  });
});
