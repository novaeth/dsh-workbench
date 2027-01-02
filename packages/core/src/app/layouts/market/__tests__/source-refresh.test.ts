import { flushTicks } from '@dsh-workbench/shared/testing';
import { describe, expect, it } from 'vitest';
import { createDiscoverSession } from '../discover/discover-session';
import { discoverHarness } from './discover-session-harness';
function orderingHarness(selectedAfter: string | null, ok = true) {
  const events: string[] = [];
  let selected: string | null = 'a';
  const h = discoverHarness({
    readDiscover: () => {
      events.push('discover');
      return Promise.resolve({
        ok: true,
        state: 'ready',
        sources: [],
        selected,
        entries: [],
        fetchedAt: 1,
      });
    },
    readSources: () => {
      events.push('sources');
      return Promise.resolve({ ok: true, sources: [], selected });
    },
    writeSources: () => {
      if (ok) selected = selectedAfter;
      return Promise.resolve(ok ? { ok: true, value: { selected: selectedAfter } } : { ok: false, message: 'failed' });
    },
    invalidateMarketSource: () => {
      events.push('invalidate');
    },
    refreshMarketSource: async () => {
      events.push('refresh');
    },
  });
  return { h, events };
}

describe('模块来源写入成功后的市场重算', () => {
  it('★ 选中的模块来源变了：先作废旧结论，再重载发现页，最后按新模块来源重算', async () => {
    const { h, events } = orderingHarness('b');
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flushTicks(16);
    events.length = 0;

    session.selectSource('b');
    await flushTicks(16);
    expect(events).toEqual(['invalidate', 'sources', 'discover', 'refresh']);
  });

  it('★ 删除当前模块来源清空选中：同样作废并按空模块来源重算', async () => {
    const { h, events } = orderingHarness(null);
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flushTicks(16);
    events.length = 0;

    session.removeSourceById('a');
    await flushTicks(16);
    expect(events).toEqual(['invalidate', 'sources', 'discover', 'refresh']);
  });

  it('选中项没变：不碰旧结论，也不额外重算', async () => {
    const { h, events } = orderingHarness('a');
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flushTicks(16);
    events.length = 0;

    session.removeSourceById('x');
    await flushTicks(16);
    expect(events).toEqual(['sources']);
  });

  it('动作失败：不重载也不重算', async () => {
    const { h, events } = orderingHarness('b', false);
    const session = createDiscoverSession(h.deps);
    session.activate();
    await flushTicks(16);
    events.length = 0;

    session.selectSource('b');
    await flushTicks(16);
    expect(events).toEqual(['sources', 'discover']);
  });
});
