import { describe, expect, it, vi } from 'vitest';
import { createManualTimers } from '@dsh-workbench/shared/testing';
import type { ActivityEntry, MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { LandingView } from '@/shared/api/host/market/market-journal';
import { createMarketJournal } from '@/shared/api/host/market/market-journal';
import { emptyMarketFacts } from '@/shared/api/host/__tests__/market-facts-fixture';
import {
  createMarketLanding,
  exhaustedLandingOf,
  landingAttemptsOf,
  landingWaitMsOf,
  marketLandedOf,
  marketLandingFailureOf,
  stalledWorkingOf,
  WORKBENCH_FAST_WINDOW_MS,
  WORKING_MAX_AGE_MS,
} from '../market-transaction/market-landing';

function entryOf(patch: Partial<ActivityEntry>): ActivityEntry {
  return {
    requestId: 'r1',
    target: 'unit:a',
    kind: 'updating',
    status: 'awaiting-landing',
    landing: 'version',
    startedAt: 0,
    ...patch,
  };
}

function factsOf(patch: Partial<MarketSnapshotFacts>): MarketSnapshotFacts {
  return { ...emptyMarketFacts(), ...patch };
}

describe('市场落地判定', () => {
  it('版本更新要等版号真的变了，不是“还在”就算落地', () => {
    const same = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] });
    expect(marketLandedOf(entryOf({ version: '2.0.0' }), same)).toBe(false);
    expect(marketLandedOf(entryOf({ version: '2.0.0' }), factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '2.0.0' }] }))).toBe(true);
  });

  it('没有目标版号时按“不再旧了”判', () => {
    const facts = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '2.0.0', latest: '2.0.0' }] });
    expect(marketLandedOf(entryOf({}), facts)).toBe(true);
    expect(marketLandedOf(entryOf({}), factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0', latest: '2.0.0' }] }))).toBe(false);
  });

  it('安装看目标在不在，给了版号就要对得上', () => {
    const facts = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] });
    expect(marketLandedOf(entryOf({ landing: 'roster' }), facts)).toBe(true);
    expect(marketLandedOf(entryOf({ landing: 'roster', version: '2.0.0' }), facts)).toBe(false);
  });

  it('卸载看目标确实没了', () => {
    expect(marketLandedOf(entryOf({ landing: 'removal', kind: 'removing' }), emptyMarketFacts())).toBe(true);
    expect(marketLandedOf(entryOf({ landing: 'removal', kind: 'removing' }), factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] }))).toBe(false);
  });

  it('插件看已装版追没追上最新', () => {
    const facts = factsOf({ plugins: [{ kind: 'runtime-plugin', pkg: '@p/x', installed: '1.0.0', latest: '2.0.0' }] });
    expect(marketLandedOf(entryOf({ target: 'plugin:@p/x', landing: 'plugin' }), facts)).toBe(false);
    expect(marketLandedOf(entryOf({ target: 'plugin:@p/x', landing: 'plugin' }), factsOf({ plugins: [{ kind: 'runtime-plugin', pkg: '@p/x', installed: '2.0.0', latest: '2.0.0' }] }))).toBe(true);
  });

  it('★ 共用依赖：能力探测不可得不算落地，需要项不 ok 也不算', () => {
    const entry = entryOf({ target: 'shared:lib:foo', landing: 'shared', kind: 'updating' });
    expect(marketLandedOf(entry, factsOf({ capabilities: null }))).toBe(false);
    expect(
      marketLandedOf(
        entry,
        factsOf({
          capabilities: {
            a: {
              unit: 'a',
              status: 'ok',
              needs: [{ id: 'n', kind: 'lib', name: 'foo', status: 'outdated', detail: '' }],
            },
          },
        }),
      ),
    ).toBe(false);
    expect(
      marketLandedOf(
        entry,
        factsOf({
          capabilities: {
            a: {
              unit: 'a',
              status: 'ok',
              needs: [{ id: 'n', kind: 'lib', name: 'foo', status: 'ok', detail: '' }],
            },
          },
        }),
      ),
    ).toBe(true);
  });

  it('工作台看外部进程给的状态', () => {
    const entry = entryOf({ target: 'workbench:self', landing: 'workbench', kind: 'updating' });
    expect(marketLandedOf(entry, factsOf({ selfUpdate: { state: 'ok' } }))).toBe(true);
    expect(marketLandedOf(entry, factsOf({ selfUpdate: { state: 'pending-restart' } }))).toBe(true);
    expect(marketLandedOf(entry, factsOf({ selfUpdate: { state: 'running' } }))).toBe(false);
    expect(marketLandedOf(entry, factsOf({ selfUpdate: { state: 'restored' } }))).toBe(false);
    expect(marketLandingFailureOf(entry, factsOf({ selfUpdate: { state: 'failed' } }))).toBe('workbench-update-failed');
    expect(marketLandingFailureOf(entry, factsOf({ selfUpdate: { state: 'restored' } }))).toBe('workbench-update-failed');
  });

  it('工作台 ok 只在本次 attempt 后落成功', async () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const journal = createMarketJournal();
      journal.write.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.write.landing('w1', undefined, undefined, startedAt);
      const ok = factsOf({ selfUpdate: { state: 'ok', at: new Date(startedAt + 1).toISOString() } });
      const stop = createMarketLanding(journal, () => ok).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(journal.query.snapshot(ok).activity[0]).toMatchObject({ status: 'succeeded', outcome: { kind: 'workbench', state: 'ok' } });
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ 12 小时都没有 selfUpdate 事实 → workbench-missing，不是一直等', async () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const journal = createMarketJournal();
      journal.write.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.write.landing('w1', undefined, undefined, startedAt);
      const none = factsOf({ selfUpdate: null });
      const stop = createMarketLanding(journal, () => none).start();
      await vi.advanceTimersByTimeAsync(12 * 60 * 60 * 1000 + 60_000);
      expect(journal.query.snapshot(none).activity[0]).toMatchObject({
        status: 'failed',
        failureCode: 'workbench-missing',
      });
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ 有 ok 但缺 at 不算本次成功，12 小时后也落 workbench-missing', async () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const journal = createMarketJournal();
      journal.write.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.write.landing('w1', undefined, undefined, startedAt);
      const noAt = factsOf({ selfUpdate: { state: 'ok' } });
      const stop = createMarketLanding(journal, () => noAt).start();
      await vi.advanceTimersByTimeAsync(12 * 60 * 60 * 1000 + 60_000);
      expect(journal.query.snapshot(noAt).activity[0]).toMatchObject({
        status: 'failed',
        failureCode: 'workbench-missing',
      });
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ selfUpdate 判 failed / restored 分别落 write-failed / restored', async () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const run = async (state: 'failed' | 'restored'): Promise<ActivityEntry | undefined> => {
        const journal = createMarketJournal();
        journal.write.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
        journal.write.landing('w1', undefined, undefined, startedAt);
        const facts = factsOf({
          selfUpdate: { state, at: new Date(startedAt + 1000).toISOString() },
        });
        const stop = createMarketLanding(journal, () => facts).start();
        await vi.advanceTimersByTimeAsync(60_000);
        stop();
        return journal.query.snapshot(facts).activity[0];
      };

      expect(await run('failed')).toMatchObject({ status: 'failed', failureCode: 'write-failed' });
      expect(await run('restored')).toMatchObject({ status: 'failed', failureCode: 'restored' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('旧 attempt 的 ok 不算本次，不落成功', async () => {
    vi.useFakeTimers();
    try {
      const startedAt = Date.now();
      const journal = createMarketJournal();
      journal.write.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.write.landing('w1', undefined, undefined, startedAt);
      const oldOk = factsOf({ selfUpdate: { state: 'ok', at: new Date(startedAt - 1000).toISOString() } });
      const stop = createMarketLanding(journal, () => oldOk).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(journal.query.snapshot(oldOk).activity[0]?.status).toBe('awaiting-landing');
      expect(journal.query.snapshot(oldOk).activity[0]?.outcome).toBeUndefined();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('调度器到点发一条落地读，确认后写成功', async () => {
    vi.useFakeTimers();
    try {
      const journal = createMarketJournal();
      const startedAt = Date.now();
      journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt });
      journal.write.landing('r1');
      const facts = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] });
      const stop = createMarketLanding(journal, () => facts).start();
      await vi.advanceTimersByTimeAsync(900);
      expect(journal.query.snapshot(facts).activity[0]).toMatchObject({ status: 'succeeded', result: 'installed' });
      expect(journal.query.snapshot(facts).reads.filter((read) => read.purpose === 'landing')).toHaveLength(1);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('能力结论到了才算落地', () => {
    const entry = entryOf({ landing: 'capability', kind: 'updating' });
    expect(marketLandedOf(entry, emptyMarketFacts())).toBe(false);
    expect(marketLandedOf(entry, factsOf({ capabilities: { a: { unit: 'a', status: 'ok', needs: [] } } }))).toBe(true);
  });

  it('★ 没有待确认目标时不去读 facts', async () => {
    vi.useFakeTimers();
    try {
      const journal = createMarketJournal();
      const readFacts = vi.fn(() => emptyMarketFacts());
      const verify = vi.fn(async () => []);
      const stop = createMarketLanding(journal, readFacts, verify).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(readFacts).not.toHaveBeenCalled();
      expect(verify).not.toHaveBeenCalled();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★ facts 读超时后不再重复开读：同一份读只发一次', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const journal = createMarketJournal();
      journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: Date.now() });
      journal.write.landing('r1', '2.0.0');
      journal.store.interrupt();
      const resolved = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '2.0.0' }] });
      let calls = 0;
      let resolveFacts: ((value: MarketSnapshotFacts) => void) | undefined;
      const readFacts = vi.fn(() => {
        calls += 1;
        if (calls > 1) return Promise.resolve(resolved);
        return new Promise<MarketSnapshotFacts>((resolve) => {
          resolveFacts = resolve;
        });
      });
      const verify = vi.fn(async () => [{ target: 'unit:a', installed: true }]);
      const stop = createMarketLanding(journal, readFacts, verify).start();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(readFacts).toHaveBeenCalledTimes(1);

      resolveFacts?.(resolved);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(journal.query.snapshot(emptyMarketFacts()).activity[0]).toMatchObject({ status: 'succeeded' });
      stop();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('★★ verify 的预算要覆盖它内部再读一次 facts 的时间', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const journal = createMarketJournal();
      journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: Date.now() });
      journal.write.landing('r1', '2.0.0');
      journal.store.interrupt();
      const current = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '2.0.0' }] });
      const verify = vi.fn(async () => {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 20_000));
        return [{ target: 'unit:a', installed: true }];
      });
      const stop = createMarketLanding(journal, () => current, verify).start();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(journal.query.snapshot(current).activity[0]).toMatchObject({ status: 'succeeded' });
      stop();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('★★ 确认读一直失败不累计成 unconfirmed（超时/失败不记成一次确认不到）', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const journal = createMarketJournal();
      journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: Date.now() });
      journal.write.landing('r1', '2.0.0');
      journal.store.interrupt();
      const current = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] });
      const verify = vi.fn(async () => {
        throw new Error('probe down');
      });
      const stop = createMarketLanding(journal, () => current, verify).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(journal.query.snapshot(current).activity[0]).toMatchObject({ status: 'interrupted' });
      expect(journal.query.snapshot(current).restartRequired[0]).toMatchObject({ state: 'confirming' });
      stop();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});

function viewOf(patch: Partial<LandingView>): LandingView {
  return { entries: [], runningLanding: new Set<string>(), confirming: [], ...patch };
}

describe('市场落地规则（视图 + 时钟，不拉账本）', () => {
  it('落地读按退避排：0 → 800 → 2800，没到点不开读', () => {
    const entry = entryOf({ startedAt: 0, landingStartedAt: 0 });
    expect(landingAttemptsOf(viewOf({ entries: [entry] }), 0)).toHaveLength(0);
    expect(landingAttemptsOf(viewOf({ entries: [entry] }), 799)).toHaveLength(0);
    expect(landingAttemptsOf(viewOf({ entries: [entry] }), 800)).toHaveLength(1);
    const waited = entryOf({ startedAt: 0, landingStartedAt: 0, landingAttempts: 1, lastLandingAt: 800 });
    expect(landingAttemptsOf(viewOf({ entries: [waited] }), 1000)).toHaveLength(0);
    expect(landingAttemptsOf(viewOf({ entries: [waited] }), 2800)).toHaveLength(1);
  });

  it('正在跑落地读的目标不重复开读', () => {
    const entry = entryOf({ startedAt: 0, landingStartedAt: 0 });
    const view = viewOf({ entries: [entry], runningLanding: new Set(['unit:a']) });
    expect(landingAttemptsOf(view, 800)).toHaveLength(0);
    expect(landingWaitMsOf(view, 800)).toBe(Number.POSITIVE_INFINITY);
  });

  it('确认耗尽：次数到 20 或等满 10 分钟都算耗尽', () => {
    const many = entryOf({ requestId: 'r-many', landingAttempts: 20, landingStartedAt: 0, startedAt: 0 });
    expect(exhaustedLandingOf(viewOf({ entries: [many] }), 1_000)).toEqual(['r-many']);
    const old = entryOf({ requestId: 'r-old', landingStartedAt: 0, startedAt: 0 });
    expect(exhaustedLandingOf(viewOf({ entries: [old] }), 600_000)).toEqual(['r-old']);
    expect(exhaustedLandingOf(viewOf({ entries: [old] }), 599_999)).toEqual([]);
  });

  it('工作台不进耗尽：先 1.5s 快查，超过 10 分钟后放慢到 60s，也不被 10 分钟耗尽', () => {
    const entry = entryOf({ requestId: 'w1', target: 'workbench:self', landing: 'workbench', startedAt: 0 });
    expect(landingWaitMsOf(viewOf({ entries: [entry] }), 0)).toBe(1_500);
    expect(landingWaitMsOf(viewOf({ entries: [entry] }), WORKBENCH_FAST_WINDOW_MS + 1)).toBe(60_000);
    expect(exhaustedLandingOf(viewOf({ entries: [entry] }), 600_000)).toEqual([]);
    expect(landingAttemptsOf(viewOf({ entries: [entry] }), 60_000)).toHaveLength(1);
  });

  it('working 卡死：超过 10 分钟挑出来，工作台不算', () => {
    const at = 1_000_000;
    const stalled = entryOf({
      requestId: 'r-work',
      status: 'working',
      startedAt: at - WORKING_MAX_AGE_MS - 1,
    });
    expect(stalledWorkingOf(viewOf({ entries: [stalled] }), at)).toEqual(['r-work']);
    const fresh = entryOf({ requestId: 'r-fresh', status: 'working', startedAt: at - 10 });
    expect(stalledWorkingOf(viewOf({ entries: [fresh] }), at)).toEqual([]);
    const workbench = entryOf({
      requestId: 'w-work',
      target: 'workbench:self',
      landing: 'workbench',
      status: 'working',
      startedAt: at - WORKING_MAX_AGE_MS - 1,
    });
    expect(stalledWorkingOf(viewOf({ entries: [workbench] }), at)).toEqual([]);
  });

  it('待确认目标每 800ms 排一次期，只有能 verify 时才算；interrupted 不依赖 canVerify', () => {
    expect(landingWaitMsOf(viewOf({ confirming: ['unit:a'] }), 20, true)).toBe(800);
    expect(landingWaitMsOf(viewOf({ confirming: ['unit:a'] }), 20, false)).toBe(Number.POSITIVE_INFINITY);
    const interrupted = entryOf({ status: 'interrupted', startedAt: 0 });
    expect(landingWaitMsOf(viewOf({ entries: [interrupted] }), 20, false)).toBe(800);
  });

  it('落地预算从进 awaiting-landing 算，不看动作开始得多早', () => {
    const at = 1_000_000;
    const entry = entryOf({
      startedAt: at - WORKING_MAX_AGE_MS - 1,
      landingStartedAt: at,
    });
    const wait = landingWaitMsOf(viewOf({ entries: [entry] }), at);
    expect(wait).toBe(800);
    expect(landingAttemptsOf(viewOf({ entries: [entry] }), at + wait)).toHaveLength(1);
  });
});

describe('时钟接缝', () => {
  it('★ 注入时钟后手动推进即可落地，不靠全局假时钟', async () => {
    const timers = createManualTimers();
    const journal = createMarketJournal();
    journal.write.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt: timers.now() });
    journal.write.landing('r1', undefined, undefined, undefined, timers.now());
    const facts = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] });
    const stop = createMarketLanding(journal, () => facts, undefined, timers).start();
    for (let i = 0; i < 4; i += 1) {
      timers.advance(900);
      for (let j = 0; j < 8; j += 1) await Promise.resolve();
    }
    expect(journal.query.snapshot(facts).activity[0]).toMatchObject({ status: 'succeeded', result: 'installed' });
    stop();
  });
});
