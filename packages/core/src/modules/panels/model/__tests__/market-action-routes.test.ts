import { describe, expect, it } from 'vitest';
import { MARKET_ACTION_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { MarketActionPayload } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { createMarketJournal, type MarketActivityFace } from '@/shared/api/host/market/market-journal';
import { marketActionRoutes } from '../market-routes/market-action-routes';

type Answer = MarketActionPayload & { readonly ok: true };

async function ask(journal: MarketActivityFace, requestId: string): Promise<Answer> {
  const route = marketActionRoutes(journal)[MARKET_ACTION_ROUTE];
  return (await route(new URLSearchParams({ requestId }))) as Answer;
}

describe('按 requestId 查动作状态', () => {
  it('★ 在跑 → in-flight，并把活动带回来', async () => {
    const journal = createMarketJournal();
    journal.activity.begin({ requestId: 'req-1', target: 'unit:argos', kind: 'updating', landing: 'version' });
    const answer = await ask(journal.activity, 'req-1');
    expect(answer).toMatchObject({
      ok: true,
      state: 'in-flight',
      entry: { requestId: 'req-1', status: 'working' },
    });
  });

  it('★ 已落定 → settled，终态种类留在活动里', async () => {
    const journal = createMarketJournal();
    journal.activity.begin({ requestId: 'req-2', target: 'unit:argos', kind: 'updating', landing: 'version' });
    journal.activity.landed('req-2');
    const answer = await ask(journal.activity, 'req-2');
    expect(answer.state).toBe('settled');
    expect(answer.entry?.status).toBe('succeeded');
  });

  it('★ 不认识的 requestId / 空 id → unknown，且不带活动', async () => {
    const journal = createMarketJournal();
    expect(await ask(journal.activity, 'never')).toEqual({ ok: true, state: 'unknown' });
    expect(await ask(journal.activity, '')).toEqual({ ok: true, state: 'unknown' });
  });
});