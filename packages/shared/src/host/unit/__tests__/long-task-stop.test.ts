import { describe, expect, it } from 'vitest';
import type { LongTaskSnapshot } from '../../../contract/long-task/tree.js';
import type { LongTaskTreeRuns } from '../long-task-host.js';
import { stopLongTaskOf } from '../long-task-stop.js';

function snapshotOf(over: Partial<LongTaskSnapshot> = {}): LongTaskSnapshot {
  return {
    id: 'run-1',
    key: 'release',
    workspace: '/w/a',
    target: 'release',
    status: 'running',
    progress: { done: 0, total: 1 },
    stages: [],
    startedAt: '2026-12-01T02:00:00.000Z',
    at: '2026-12-01T02:10:00.000Z',
    seen: false,
    ...over,
  };
}

function facadeOf(
  snapshots: readonly LongTaskSnapshot[],
  over: Partial<LongTaskTreeRuns> = {},
): LongTaskTreeRuns {
  return {
    recent: () => snapshots,
    current: (workspace) => snapshots.filter((snapshot) => snapshot.workspace === workspace),
    snapshot: (id) => snapshots.find((snapshot) => snapshot.id === id) ?? null,
    stop: () => false,
    seen: () => false,
    recheck: () => false,
    answer: () => false,
    stoppableOf: () => false,
    ...over,
  };
}

describe('长任务停止：一次停止的全部判定只在这里', () => {
  it('★★ 可停：stop(id, by) 发一次，回 stopped（unit / id / target）', () => {
    const calls: Array<readonly [string, string | undefined]> = [];
    const runs = facadeOf([snapshotOf({ target: 'env-prod' })], {
      stoppableOf: () => true,
      stop: (id, by) => {
        calls.push([id, by]);
        return true;
      },
    });

    expect(
      stopLongTaskOf({ runs, unit: 'inventory', id: 'run-1', workspace: '/w/a', by: 's1' }),
    ).toEqual({ kind: 'stopped', unit: 'inventory', id: 'run-1', target: 'env-prod' });
    expect(calls).toEqual([['run-1', 's1']]);
  });

  it('★★ by 缺省时原样交给 runs.stop', () => {
    const calls: Array<readonly [string, string | undefined]> = [];
    const runs = facadeOf([snapshotOf()], {
      stoppableOf: () => true,
      stop: (id, by) => {
        calls.push([id, by]);
        return true;
      },
    });

    expect(stopLongTaskOf({ runs, unit: 'inventory', id: 'run-1', workspace: '/w/a' })).toEqual({
      kind: 'stopped',
      unit: 'inventory',
      id: 'run-1',
      target: 'release',
    });
    expect(calls).toEqual([['run-1', undefined]]);
  });

  it('★★ 缺 id：missing-id，什么都不查', () => {
    let looked = false;
    const runs = facadeOf([snapshotOf()], {
      snapshot: () => {
        looked = true;
        return snapshotOf();
      },
    });

    expect(stopLongTaskOf({ runs, unit: 'inventory', id: '   ', workspace: '/w/a' })).toEqual({
      kind: 'missing-id',
    });
    expect(looked).toBe(false);
  });

  it('★★ 没有这条任务：not-found', () => {
    const runs = facadeOf([snapshotOf()], { stoppableOf: () => true });

    expect(stopLongTaskOf({ runs, unit: 'inventory', id: 'run-9', workspace: '/w/a' })).toEqual({
      kind: 'not-found',
    });
  });

  it('★★ 工作区为空：no-workspace（null / undefined / 空串 / 空白）', () => {
    let stopped = false;
    const runs = facadeOf([snapshotOf()], {
      stoppableOf: () => true,
      stop: () => {
        stopped = true;
        return true;
      },
    });

    for (const workspace of [null, undefined, '', '   ']) {
      expect(stopLongTaskOf({ runs, unit: 'inventory', id: 'run-1', workspace })).toEqual({
        kind: 'no-workspace',
        workspace: '/w/a',
      });
    }
    expect(stopped).toBe(false);
  });

  it('★★ 已经在停：already-stopping，不发 stop', () => {
    let stopped = false;
    const runs = facadeOf([snapshotOf({ status: 'stopping', target: 'env-prod' })], {
      stoppableOf: () => true,
      stop: () => {
        stopped = true;
        return true;
      },
    });

    expect(stopLongTaskOf({ runs, unit: 'inventory', id: 'run-1', workspace: '/w/a' })).toEqual({
      kind: 'already-stopping',
      unit: 'inventory',
      id: 'run-1',
      target: 'env-prod',
    });
    expect(stopped).toBe(false);
  });

  it('★★ 模块没声明 stoppable：not-stoppable，不发 stop', () => {
    let stopped = false;
    const runs = facadeOf([snapshotOf({ target: 'env-prod' })], {
      stoppableOf: () => false,
      stop: () => {
        stopped = true;
        return true;
      },
    });

    expect(stopLongTaskOf({ runs, unit: 'inventory', id: 'run-1', workspace: '/w/a' })).toEqual({
      kind: 'not-stoppable',
      unit: 'inventory',
      id: 'run-1',
      target: 'env-prod',
    });
    expect(stopped).toBe(false);
  });

  it('★★ 外区：out-of-workspace（带任务所在工作区），不发 stop', () => {
    let stopped = false;
    const outside = facadeOf([snapshotOf({ workspace: '/w/b' })], {
      stoppableOf: () => true,
      stop: () => {
        stopped = true;
        return true;
      },
    });
    const sibling = facadeOf([snapshotOf({ workspace: '/w/a' })], {
      stoppableOf: () => true,
      stop: () => {
        stopped = true;
        return true;
      },
    });

    expect(stopLongTaskOf({ runs: outside, unit: 'inventory', id: 'run-1', workspace: '/w/a' })).toEqual({
      kind: 'out-of-workspace',
      workspace: '/w/b',
    });
    expect(stopLongTaskOf({ runs: sibling, unit: 'inventory', id: 'run-1', workspace: '/w/ab' })).toEqual({
      kind: 'out-of-workspace',
      workspace: '/w/a',
    });
    expect(stopped).toBe(false);
  });

  it('★★ 工作区围栏含子目录：根放行子目录，子目录不放行根', () => {
    const stopped: string[] = [];
    const inside = facadeOf([snapshotOf({ workspace: '/w/a/sub' })], {
      stoppableOf: () => true,
      stop: (id) => {
        stopped.push(id);
        return true;
      },
    });
    const outer = facadeOf([snapshotOf({ workspace: '/w/a' })], {
      stoppableOf: () => true,
      stop: (id) => {
        stopped.push(id);
        return true;
      },
    });

    expect(stopLongTaskOf({ runs: inside, unit: 'inventory', id: 'run-1', workspace: '/w/a' })).toEqual({
      kind: 'stopped',
      unit: 'inventory',
      id: 'run-1',
      target: 'release',
    });
    expect(stopLongTaskOf({ runs: outer, unit: 'inventory', id: 'run-1', workspace: '/w/a/sub' })).toEqual({
      kind: 'out-of-workspace',
      workspace: '/w/a',
    });
    expect(stopped).toEqual(['run-1']);
  });

  it('★★ stop 返回 false：not-running，带快照状态', () => {
    for (const status of ['ok', 'stopped', 'failed', 'running'] as const) {
      const runs = facadeOf([snapshotOf({ status })], {
        stoppableOf: () => true,
        stop: () => false,
      });

      expect(stopLongTaskOf({ runs, unit: 'inventory', id: 'run-1', workspace: '/w/a' })).toEqual({
        kind: 'not-running',
        status,
      });
    }
  });

  it('★★ 判定顺序：围栏先于正在停，正在停先于不可停', () => {
    const stoppingOutside = facadeOf([snapshotOf({ status: 'stopping', workspace: '/w/b' })], {
      stoppableOf: () => true,
    });
    const stoppingUnstoppable = facadeOf([snapshotOf({ status: 'stopping' })], {
      stoppableOf: () => false,
    });

    expect(
      stopLongTaskOf({ runs: stoppingOutside, unit: 'inventory', id: 'run-1', workspace: '/w/a' }),
    ).toEqual({ kind: 'out-of-workspace', workspace: '/w/b' });
    expect(
      stopLongTaskOf({ runs: stoppingUnstoppable, unit: 'inventory', id: 'run-1', workspace: '/w/a' }),
    ).toEqual({ kind: 'already-stopping', unit: 'inventory', id: 'run-1', target: 'release' });
  });
});
