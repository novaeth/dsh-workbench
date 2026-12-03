import { describe, expect, it } from 'vitest';
import { MARKET_VERIFY_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { emptyMarketFacts, MarketJournal } from '@/shared/api/host/market-journal';
import { marketVerifyRoutes } from '../market-verify-routes';

describe('market/verify 路由', () => {
  it('确认已装 -> completed + confirmed，并清掉重启标记', async () => {
    const journal = new MarketJournal();
    journal.restartRequired({ target: 'unit:a', kind: 'module', requestId: 'r1', reason: 'applied' });
    const route = marketVerifyRoutes(journal, (targets) => targets.map((target) => ({ target, installed: true })))[MARKET_VERIFY_ROUTE];
    await route?.(new URLSearchParams({ targets: 'unit:a' }));
    expect(journal.snapshot(emptyMarketFacts()).reads[0]).toMatchObject({
      purpose: 'verification',
      status: 'completed',
      outcome: 'confirmed',
    });
    expect(journal.snapshot(emptyMarketFacts()).restartRequired).toHaveLength(0);
  });

  it('没装上 -> not-installed', async () => {
    const journal = new MarketJournal();
    const route = marketVerifyRoutes(journal, (targets) => targets.map((target) => ({ target, installed: false })))[MARKET_VERIFY_ROUTE];
    await route?.(new URLSearchParams({ targets: 'unit:a' }));
    expect(journal.snapshot(emptyMarketFacts()).reads[0]).toMatchObject({
      purpose: 'verification',
      status: 'completed',
      outcome: 'not-installed',
    });
  });
});
