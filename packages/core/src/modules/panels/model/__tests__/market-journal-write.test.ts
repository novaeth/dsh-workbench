import { describe, expect, it } from 'vitest';
import type { MarketService } from '../market';
import { MarketJournal, emptyMarketFacts } from '@/shared/api/host/market-journal';
import { withMarketJournal } from '../market-journal-write';

const facts = emptyMarketFacts();

function fakeMarket(overrides: Record<string, unknown>): MarketService {
  return overrides as unknown as MarketService;
}

describe('市场写入口 journal 代理', () => {
  it('安装写成功先记 awaiting-landing，不冒充 installed', async () => {
    const journal = new MarketJournal();
    const market = withMarketJournal(fakeMarket({ install: async () => ({ unit: 'a' }) }), journal);
    await market.install('a');
    expect(journal.snapshot(facts).activity[0]).toMatchObject({
      target: 'unit:a',
      kind: 'installing',
      status: 'awaiting-landing',
    });
  });

  it('卸载写成功只进 awaiting-landing，等落地读确认', async () => {
    const journal = new MarketJournal();
    const market = withMarketJournal(fakeMarket({ uninstall: async () => ({ entry: { unit: 'a' } }) }), journal);
    await market.uninstall('a');
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ kind: 'removing', status: 'awaiting-landing' });
  });

  it('按 spec 安装成功后把 spec target 换成真实 unit，落地读才找得到', async () => {
    const journal = new MarketJournal();
    const market = withMarketJournal(
      fakeMarket({ installBundle: async () => ({ module: { unit: 'a' }, change: {} }) }),
      journal,
    );
    await market.installBundle('@a/b');
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ target: 'unit:a', status: 'awaiting-landing' });
  });

  it('失败记 failed 并继续抛错', async () => {
    const journal = new MarketJournal();
    const market = withMarketJournal(fakeMarket({ update: async () => { throw new Error('boom'); } }), journal);
    await expect(market.update('a')).rejects.toThrow('boom');
    expect(journal.snapshot(facts).activity[0]).toMatchObject({ status: 'failed', failure: 'boom' });
  });

  it('restart-required 写记录并落 succeeded', async () => {
    const journal = new MarketJournal();
    const market = withMarketJournal(
      fakeMarket({ updateBundle: async () => ({ change: { application: 'restart-required' } }) }),
      journal,
    );
    await market.updateBundle('a');
    const snapshot = journal.snapshot(facts);
    expect(snapshot.activity[0]?.status).toBe('succeeded');
    expect(snapshot.restartRequired[0]).toMatchObject({ target: 'unit:a', kind: 'module' });
  });
});
