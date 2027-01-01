import { describe, expect, it } from 'vitest';
import { intentActOf, type IntentActSpec } from '../unit/intent-act';
import { noticeMessage, takeHeldNotices, type NoticeAgent, type NoticeMessage } from '../unit/notice';
import { createHeldNotices } from '../diy/held-notices';

const held = createHeldNotices();

interface DemoState {
  readonly sessionId: string;
  readonly phase: string;
}

function agentOf(status = 'idle'): { agent: NoticeAgent; sent: Array<[string, NoticeMessage]> } {
  const sent: Array<[string, NoticeMessage]> = [];
  return {
    sent,
    agent: {
      status,
      inject: (message) => sent.push(['inject', message]),
      followup: (message) => sent.push(['followup', message]),
    },
  };
}

const baseSpec = (overrides: Partial<IntentActSpec<'go' | 'halt', DemoState, { live(at: number): DemoState | null }>> = {}) => {
  const state: DemoState = { sessionId: 's1', phase: 'armed' };
  const store = { live: () => state };
  const spec: IntentActSpec<'go' | 'halt', DemoState, typeof store> = {
    parse: (raw) => (raw === 'go' || raw === 'halt' ? raw : null),
    invalidText: 'bad',
    unavailableText: 'none',
    refusalText: (code) => `refused:${code}`,
    mode: (intent) => (intent === 'halt' ? 'drop' : 'wake'),
    notice: (intent, one) => ({ message: noticeMessage(`text:${intent}:${one.phase}`, `sum:${intent}`), summary: `sum:${intent}` }),
    transition: (_store, intent) => ({ ok: true, state: { ...state, phase: intent }, extra: { extra: intent } }),
    ...overrides,
  };
  return { state, store, spec };
};

describe('intentActOf', () => {
  it('拒掉不认识意图与没有 live 态的请求', async () => {
    const { store, spec } = baseSpec();
    const invalid = intentActOf({ held, store: () => store, agents: () => undefined }, spec);
    expect(invalid.handle({ intent: 'x' })).toEqual({ ok: false, text: 'bad' });
    const empty = intentActOf({ held, store: () => undefined, agents: () => undefined }, spec);
    expect(empty.handle({ intent: 'go' })).toEqual({ ok: false, text: 'none' });
  });

  it('同步过渡同步回执，并按 mode 投递通知、合并 extra', () => {
    const { store, spec } = baseSpec();
    const target = agentOf('idle');
    const resource = intentActOf({ held, store: () => store, agents: () => ({ get: () => target.agent }), now: () => 10 }, spec);
    const receipt = resource.handle({ intent: 'go' });
    expect(receipt).toMatchObject({ ok: true, intent: 'go', delivered: 'followup', summary: 'sum:go', extra: 'go' });
    expect(target.sent).toHaveLength(1);
    expect(takeHeldNotices('s1', held)).toHaveLength(0);
  });

  it('transition 拒绝走 refusalText，不投递通知', async () => {
    const { store, spec } = baseSpec({ transition: () => ({ ok: false, code: 'no', state: { sessionId: 's1', phase: 'armed' } }) });
    const target = agentOf('idle');
    const resource = intentActOf({ held, store: () => store, agents: () => ({ get: () => target.agent }) }, spec);
    expect(await resource.handle({ intent: 'go' })).toEqual({ ok: false, text: 'refused:no' });
    expect(target.sent).toHaveLength(0);
  });

  it('异步 transition/settle 返回 Promise；halt 的 drop 模式对空会话不挂队', async () => {
    const settled: string[] = [];
    const { store, spec } = baseSpec({
      transition: async (_store, intent) => {
        await Promise.resolve();
        return { ok: true, state: { sessionId: 's1', phase: intent } };
      },
      settle: async (_store, intent) => {
        settled.push(intent);
      },
    });
    const resource = intentActOf({ held, store: () => store, agents: () => undefined }, spec);
    const pending = resource.handle({ intent: 'go' });
    expect(pending).toBeInstanceOf(Promise);
    expect(await pending).toMatchObject({ ok: true, delivered: 'held', summary: 'sum:go' });
    expect(takeHeldNotices('s1', held)).toHaveLength(1);
    expect(await resource.handle({ intent: 'halt' })).toMatchObject({ ok: true, delivered: 'none' });
    expect(settled).toEqual(['go', 'halt']);
  });

  it('sync transition + 异步 settle 也返回 Promise，并在 settle 后收尾', async () => {
    const { store, spec } = baseSpec({ settle: async () => Promise.resolve() });
    const resource = intentActOf({ held, store: () => store, agents: () => undefined }, spec);
    const pending = resource.handle({ intent: 'go' });
    expect(pending).toBeInstanceOf(Promise);
    expect(await pending).toMatchObject({ ok: true, delivered: 'held' });
  });

  it('deps.notice 覆盖默认文案生成器', () => {
    takeHeldNotices('s1', held);
    const { store, spec } = baseSpec();
    const resource = intentActOf(
      {
        held,
        store: () => store,
        agents: () => undefined,
        notice: (intent) => ({ message: noticeMessage(`custom:${intent}`, 'custom'), summary: 'custom' }),
      },
      spec,
    );
    expect(resource.handle({ intent: 'go' })).toMatchObject({ summary: 'custom' });
    expect(takeHeldNotices('s1', held)[0]?.content[0]?.text).toBe('custom:go');
  });
});
