import { describe, expect, it, vi } from 'vitest';
import type { ActivityEntry, MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { createMarketJournal, emptyMarketFacts } from '@/shared/api/host/market/market-journal';
import { createMarketLanding, marketLandedOf, marketLandingFailureOf } from '../market-transaction/market-landing';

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
      journal.activity.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.activity.landing('w1', undefined, undefined, startedAt);
      const ok = factsOf({ selfUpdate: { state: 'ok', at: new Date(startedAt + 1).toISOString() } });
      const stop = createMarketLanding(journal, () => ok).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(journal.snapshot.snapshot(ok).activity[0]).toMatchObject({ status: 'succeeded', outcome: { kind: 'workbench', state: 'ok' } });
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
      journal.activity.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.activity.landing('w1', undefined, undefined, startedAt);
      const none = factsOf({ selfUpdate: null });
      const stop = createMarketLanding(journal, () => none).start();
      await vi.advanceTimersByTimeAsync(12 * 60 * 60 * 1000 + 60_000);
      expect(journal.snapshot.snapshot(none).activity[0]).toMatchObject({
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
      journal.activity.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.activity.landing('w1', undefined, undefined, startedAt);
      const noAt = factsOf({ selfUpdate: { state: 'ok' } });
      const stop = createMarketLanding(journal, () => noAt).start();
      await vi.advanceTimersByTimeAsync(12 * 60 * 60 * 1000 + 60_000);
      expect(journal.snapshot.snapshot(noAt).activity[0]).toMatchObject({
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
        journal.activity.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
        journal.activity.landing('w1', undefined, undefined, startedAt);
        const facts = factsOf({
          selfUpdate: { state, at: new Date(startedAt + 1000).toISOString() },
        });
        const stop = createMarketLanding(journal, () => facts).start();
        await vi.advanceTimersByTimeAsync(60_000);
        stop();
        return journal.snapshot.snapshot(facts).activity[0];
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
      journal.activity.begin({ requestId: 'w1', target: 'workbench:self', kind: 'updating', landing: 'workbench', startedAt });
      journal.activity.landing('w1', undefined, undefined, startedAt);
      const oldOk = factsOf({ selfUpdate: { state: 'ok', at: new Date(startedAt - 1000).toISOString() } });
      const stop = createMarketLanding(journal, () => oldOk).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(journal.snapshot.snapshot(oldOk).activity[0]?.status).toBe('awaiting-landing');
      expect(journal.snapshot.snapshot(oldOk).activity[0]?.outcome).toBeUndefined();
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
      journal.activity.begin({ requestId: 'r1', target: 'unit:a', kind: 'installing', landing: 'roster', startedAt });
      journal.activity.landing('r1');
      const facts = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] });
      const stop = createMarketLanding(journal, () => facts).start();
      await vi.advanceTimersByTimeAsync(900);
      expect(journal.snapshot.snapshot(facts).activity[0]).toMatchObject({ status: 'succeeded', result: 'installed' });
      expect(journal.snapshot.snapshot(facts).reads.filter((read) => read.purpose === 'landing')).toHaveLength(1);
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
      journal.activity.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: Date.now() });
      journal.activity.landing('r1', '2.0.0');
      journal.snapshot.interrupt();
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
      expect(journal.snapshot.snapshot(emptyMarketFacts()).activity[0]).toMatchObject({ status: 'succeeded' });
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
      journal.activity.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: Date.now() });
      journal.activity.landing('r1', '2.0.0');
      journal.snapshot.interrupt();
      const current = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '2.0.0' }] });
      const verify = vi.fn(async () => {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 20_000));
        return [{ target: 'unit:a', installed: true }];
      });
      const stop = createMarketLanding(journal, () => current, verify).start();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(journal.snapshot.snapshot(current).activity[0]).toMatchObject({ status: 'succeeded' });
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
      journal.activity.begin({ requestId: 'r1', target: 'unit:a', kind: 'updating', landing: 'version', startedAt: Date.now() });
      journal.activity.landing('r1', '2.0.0');
      journal.snapshot.interrupt();
      const current = factsOf({ versions: [{ unit: 'a', pkg: 'pkg-a', installed: '1.0.0' }] });
      const verify = vi.fn(async () => {
        throw new Error('probe down');
      });
      const stop = createMarketLanding(journal, () => current, verify).start();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(journal.snapshot.snapshot(current).activity[0]).toMatchObject({ status: 'interrupted' });
      expect(journal.snapshot.snapshot(current).restartRequired[0]).toMatchObject({ state: 'confirming' });
      stop();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});
