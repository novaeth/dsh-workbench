import { describe, expect, it } from 'vitest';
import type {
  ActivityEntry,
  ActivityStatus,
  ReadEntry,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { deriveMarketDisplay, emptyMarketSnapshot } from '../../market/market-rows/market-display';
import type { ClientFacts } from '../../market/market-rows/market-display-types';
import type { MarketRow } from '../../market/market-rows/market-row-types';
import {
  targetDisplayOf,
  type TargetDisplayFacts,
  type TargetDisplayInput,
} from '../../market/market-rows/market-target-display';
import { rowOf } from '../../market/__tests__/row-fixture';

const MARKET_FACTS: TargetDisplayFacts['market'] = {
  installed: [],
  versions: [],
  plugins: [],
  workbenchVersion: null,
  selfUpdate: null,
  capabilities: null,
};

function factsOf(client: Partial<ClientFacts> = {}, market: Partial<TargetDisplayFacts['market']> = {}): TargetDisplayFacts {
  return {
    client: { clientSessionStartedAt: 0, ...client },
    market: { ...MARKET_FACTS, ...market },
  };
}

function entryOf(over: Partial<ActivityEntry> & { readonly status: ActivityStatus }): ActivityEntry {
  return {
    requestId: 'r1',
    target: 'unit:a',
    kind: 'updating',
    landing: 'roster',
    startedAt: 10,
    ...over,
  };
}

function inputOf(over: Partial<TargetDisplayInput> = {}): TargetDisplayInput {
  return {
    target: 'unit:a',
    activities: [],
    reads: [],
    restarts: [],
    facts: factsOf(),
    serverNow: 100,
    ...over,
  };
}

const readOf = (read: Record<string, unknown>): ReadEntry => read as unknown as ReadEntry;

const restartOf = (over: Record<string, unknown> = {}): RestartRequired =>
  ({ target: 'unit:a', kind: 'module', state: 'pending', requestId: 'r1', reason: 'applied', since: 5, ...over }) as unknown as RestartRequired;

const STEP = { kind: 'steps', done: 1, total: 2, stage: 'execute', at: 5 } as const;

describe('目标显示归约 targetDisplayOf', () => {
  it('进行中活动 → progress，超过 15 秒算 slow', () => {
    const display = targetDisplayOf(inputOf({ activities: [entryOf({ status: 'working' })] }));
    expect(display.progress).toMatchObject({ requestId: 'r1', kind: 'updating', phase: 'working', slow: false });
    const slow = targetDisplayOf(inputOf({ serverNow: 25_001, activities: [entryOf({ status: 'working' })] }));
    expect(slow.progress?.slow).toBe(true);
  });

  it('等落地时把步骤算到总步数', () => {
    const display = targetDisplayOf(
      inputOf({ activities: [entryOf({ status: 'awaiting-landing', progress: STEP })] }),
    );
    expect(display.progress?.step).toEqual({ kind: 'steps', done: 2, total: 2, stage: 'landing', at: 5 });
  });

  it('成功条目等验证读 → confirming 进度', () => {
    const display = targetDisplayOf(
      inputOf({
        activities: [entryOf({ status: 'succeeded' })],
        reads: [
          readOf({
            readId: 'v1',
            purpose: 'verification',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'running',
            startedAt: 20,
          }),
        ],
      }),
    );
    expect(display.progress).toMatchObject({ requestId: 'r1', phase: 'confirming', slow: false });
    expect(display.terminal).toBeUndefined();
  });

  it('终态条目 → terminal 与发生时刻', () => {
    const display = targetDisplayOf(inputOf({ activities: [entryOf({ status: 'failed' })] }));
    expect(display.terminal).toBe('failed');
    expect(display.at).toBe(10);
    expect(display.progress).toBeUndefined();
  });

  it('unit 行的 spec 条目更新时回填终态', () => {
    const row: MarketRow = rowOf({ id: 'a', titleKey: 'a', state: 'outdated', pkg: '@acme/mod' });
    const display = targetDisplayOf(
      inputOf({
        row,
        activities: [
          entryOf({ status: 'succeeded', startedAt: 10 }),
          entryOf({ target: 'spec:@acme/mod@1.0.0', requestId: 'r2', status: 'failed', startedAt: 20 }),
        ],
      }),
    );
    expect(display.terminal).toBe('failed');
    expect(display.at).toBe(20);
  });

  it('工作台自更新进行中保留既有进度', () => {
    const row: MarketRow = rowOf({
      id: 'workbench:self',
      titleKey: 'workbench',
      kind: 'workbench',
      state: 'pending-restart',
      selfUpdateProgress: { done: 1, total: 2, step: 'install' } as never,
    });
    const display = targetDisplayOf(
      inputOf({
        target: 'workbench:self',
        row,
        activities: [entryOf({ target: 'workbench:self', requestId: 'r9', status: 'working' })],
      }),
    );
    expect(display.progress).toEqual({
      requestId: 'r9',
      kind: 'updating',
      phase: 'working',
      slow: false,
    });
  });

  it('工作台自更新推进没有活动时补一条等落地进度', () => {
    const row: MarketRow = rowOf({
      id: 'workbench:self',
      titleKey: 'workbench',
      kind: 'workbench',
      state: 'pending-restart',
      selfUpdateProgress: { done: 1, total: 2, step: 'install' } as never,
    });
    const display = targetDisplayOf(inputOf({ target: 'workbench:self', row }));
    expect(display.progress).toEqual({
      requestId: 'workbench:self',
      kind: 'updating',
      phase: 'awaiting-landing',
      slow: false,
    });
  });

  it('工作台自更新落地后让出进度', () => {
    const row: MarketRow = rowOf({ id: 'workbench:self', titleKey: 'workbench', kind: 'workbench', state: 'installed' });
    const display = targetDisplayOf(
      inputOf({
        target: 'workbench:self',
        row,
        activities: [entryOf({ target: 'workbench:self', requestId: 'r9', status: 'working' })],
        facts: factsOf({}, { selfUpdate: { state: 'ok' } as never }),
      }),
    );
    expect(display.progress).toBeUndefined();
  });

  it('重启记录 → restart-required / confirming', () => {
    const pending = targetDisplayOf(inputOf({ restarts: [restartOf()] }));
    expect(pending.terminal).toBe('restart-required');
    const confirming = targetDisplayOf(
      inputOf({ restarts: [restartOf({ state: 'confirming', requestId: 'r7' })] }),
    );
    expect(confirming.terminal).toBeUndefined();
    expect(confirming.progress).toMatchObject({ requestId: 'r7', kind: 'installing', phase: 'confirming' });
  });

  it('同一请求的落地读失败 → failed', () => {
    const display = targetDisplayOf(
      inputOf({
        activities: [entryOf({ status: 'awaiting-landing' })],
        reads: [
          readOf({
            readId: 'l1',
            requestId: 'r1',
            purpose: 'landing',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'failed',
            reason: 'timeout',
            startedAt: 20,
          }),
        ],
      }),
    );
    expect(display.progress).toBeUndefined();
    expect(display.terminal).toBe('failed');
  });

  it('全局读失败 → probe-timeout', () => {
    const display = targetDisplayOf(
      inputOf({
        facts: factsOf({ clientSessionStartedAt: 30, rowTargets: new Set(['unit:a']) }),
        reads: [
          readOf({
            readId: 'g1',
            purpose: 'global',
            scope: { mode: 'all' },
            status: 'failed',
            reason: 'network',
            startedAt: 20,
          }),
        ],
      }),
    );
    expect(display.terminal).toBe('probe-timeout');
  });

  it('会话前的完成读过期为 unknown，上次已确认的保留', () => {
    const read = readOf({
      readId: 'g1',
      purpose: 'verification',
      scope: { mode: 'targets', targets: ['unit:a'] },
      status: 'completed',
      outcome: 'confirmed',
      startedAt: 1,
      concludedAt: 5,
    });
    const stale = targetDisplayOf(inputOf({ facts: factsOf({ clientSessionStartedAt: 10 }), reads: [read] }));
    expect(stale.terminal).toBe('unknown');
    const kept = targetDisplayOf(
      inputOf({
        facts: factsOf({ clientSessionStartedAt: 10, lastConclusions: new Set(['unit:a']) }),
        reads: [read],
      }),
    );
    expect(kept.terminal).toBeUndefined();
  });

  it('验证读 confirmed / not-installed → succeeded / failed', () => {
    const confirmed = targetDisplayOf(
      inputOf({
        reads: [
          readOf({
            readId: 'v1',
            purpose: 'verification',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'confirmed',
            startedAt: 20,
            concludedAt: 30,
          }),
        ],
      }),
    );
    expect(confirmed.terminal).toBe('succeeded');
    const absent = targetDisplayOf(
      inputOf({
        reads: [
          readOf({
            readId: 'v2',
            purpose: 'verification',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'completed',
            outcome: 'not-installed',
            startedAt: 20,
            concludedAt: 30,
          }),
        ],
      }),
    );
    expect(absent.terminal).toBe('failed');
  });

  it('unknown 行上的运行中检查读 → checking 进度', () => {
    const row: MarketRow = rowOf({ id: 'a', titleKey: 'a', state: 'unknown' });
    const display = targetDisplayOf(
      inputOf({
        row,
        serverNow: 40_000,
        reads: [
          readOf({
            readId: 'c1',
            requestId: 'req-c',
            purpose: 'global',
            scope: { mode: 'targets', targets: ['unit:a'] },
            status: 'running',
            startedAt: 10,
          }),
        ],
      }),
    );
    expect(display.progress).toEqual({
      requestId: 'req-c',
      kind: 'checking',
      phase: 'checking',
      slow: true,
    });
  });

  it('spec 目标的进度映射回带 pkg 的模块行', () => {
    const row: MarketRow = rowOf({ id: 'a', titleKey: 'a', state: 'outdated', pkg: '@acme/mod' });
    const display = targetDisplayOf(
      inputOf({
        row,
        activities: [
          entryOf({ target: 'spec:@acme/mod@1.0.0', status: 'working', progress: STEP }),
        ],
      }),
    );
    expect(display.progress?.step).toEqual(STEP);
  });

  it('★ 前缀同名的包不借用隔壁的 spec 进度', () => {
    const activities = [entryOf({ target: 'spec:@acme/ab@1.2.0', status: 'working', progress: STEP })];
    const row: MarketRow = rowOf({ id: 'a', titleKey: 'a', state: 'outdated', pkg: '@acme/a' });
    const display = targetDisplayOf(inputOf({ row, activities }));
    expect(display.progress).toBeUndefined();
    expect(display.terminal).toBeUndefined();
    const sibling: MarketRow = rowOf({ id: 'ab', titleKey: 'ab', state: 'outdated', pkg: '@acme/ab' });
    expect(targetDisplayOf(inputOf({ row: sibling, activities })).progress?.step).toEqual(STEP);
  });

  it('★ 多条 spec 条目取本包最新的一条回填终态', () => {
    const row: MarketRow = rowOf({ id: 'a', titleKey: 'a', state: 'outdated', pkg: '@acme/mod' });
    const activities = [
      entryOf({ target: 'spec:@acme/mod@1.0.0', requestId: 'r2', status: 'failed', startedAt: 20 }),
      entryOf({ target: 'spec:@acme/mod@2.0.0', requestId: 'r3', status: 'failed', startedAt: 40 }),
      entryOf({ target: 'spec:@acme/mod-extra@1.0.0', requestId: 'r4', status: 'failed', startedAt: 60 }),
    ];
    const display = targetDisplayOf(inputOf({ row, activities }));
    expect(display.terminal).toBe('failed');
    expect(display.at).toBe(40);
  });

  it('带 origin 的活动也写到 origin 目标', () => {
    const display = targetDisplayOf(
      inputOf({
        activities: [entryOf({ target: 'plugin:p', origin: 'a', status: 'working' })],
      }),
    );
    expect(display.progress?.phase).toBe('working');
  });
});

describe('deriveMarketDisplay 按目标归约', () => {
  it('孤儿目标的活动也进 progress 表', () => {
    const snapshot = {
      ...emptyMarketSnapshot(),
      serverNow: 100,
      activity: [entryOf({ target: 'unit:ghost', status: 'working' })],
    };
    const display = deriveMarketDisplay({ snapshot, facts: { clientSessionStartedAt: 0 } });
    expect(display.progress.get('unit:ghost')?.phase).toBe('working');
  });
});