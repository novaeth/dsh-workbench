import { describe, expect, it } from 'vitest';
import type { LongTaskSnapshot } from '../../../contract/long-task/tree.js';
import type { LongTaskTreeRuns } from '../long-task-host.js';
import { longTaskStatusWord, stopLongTaskOf } from '../long-task-stop.js';
import { stopVerdictOf } from '../long-task-verdict.js';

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

describe('长任务停止的结论：outcome → 判词只在这里', () => {
  const stopped = { kind: 'stopped', unit: 'inventory', id: 'run-1', target: 'env-prod' } as const;
  const alreadyStopping = {
    kind: 'already-stopping',
    unit: 'inventory',
    id: 'run-1',
    target: 'env-prod',
  } as const;

  it('★★ stopped：两种读者同一句成功文案', () => {
    const expected = {
      ok: true,
      stopped: true,
      text: '已请求停止：inventory · env-prod（run-1）。模块完成之后才会变成已停止。',
    };
    expect(stopVerdictOf(stopped, 'user')).toEqual(expected);
    expect(stopVerdictOf(stopped, 'agent')).toEqual(expected);
  });

  it('★★ missing-id：用户说重试，agent 指到清单工具', () => {
    expect(stopVerdictOf({ kind: 'missing-id' }, 'user')).toEqual({
      ok: false,
      stopped: false,
      text: '没有指明要停哪一趟，请重试。',
    });
    expect(stopVerdictOf({ kind: 'missing-id' }, 'agent')).toEqual({
      ok: false,
      stopped: false,
      text: '需要 unit 与 id（都从 workbench_long_tasks_list 取）。',
    });
  });

  it('★★ not-found：用户让重开面板，agent 让核对 unit 与 id', () => {
    expect(stopVerdictOf({ kind: 'not-found' }, 'user')).toEqual({
      ok: false,
      stopped: false,
      text: '没有这条任务，列表可能已经变化。请重新打开面板。',
    });
    expect(stopVerdictOf({ kind: 'not-found' }, 'agent')).toEqual({
      ok: false,
      stopped: false,
      text: '没有这条长任务：unit 与 id 不匹配；先用 workbench_long_tasks_list 核对。',
    });
  });

  it('★★ 缺工作区 / 外区：两种读者共用一句，带任务所在工作区', () => {
    expect(stopVerdictOf({ kind: 'no-workspace', workspace: '/w/a' }, 'user')).toEqual({
      ok: false,
      stopped: false,
      text: '这条长任务不在当前工作区（位于 /w/a），未执行停止。',
    });
    expect(stopVerdictOf({ kind: 'out-of-workspace', workspace: '/w/b' }, 'agent')).toEqual({
      ok: false,
      stopped: false,
      text: '这条长任务不在当前工作区（位于 /w/b），未执行停止。',
    });
  });

  it('★★ already-stopping：用户等结束，agent 被告知别重复调', () => {
    expect(stopVerdictOf(alreadyStopping, 'user')).toEqual({
      ok: false,
      stopped: false,
      text: '这条任务正在停止，等它结束后再试。',
    });
    expect(stopVerdictOf(alreadyStopping, 'agent')).toEqual({
      ok: false,
      stopped: false,
      text: '这条长任务正在停止（inventory · env-prod）；完成后状态变为已停止，无需重复调用。',
    });
  });

  it('★★ not-stoppable：两种读者同一句', () => {
    for (const reader of ['user', 'agent'] as const) {
      expect(
        stopVerdictOf(
          { kind: 'not-stoppable', unit: 'inventory', id: 'run-1', target: 'env-prod' },
          reader,
        ),
      ).toEqual({
        ok: false,
        stopped: false,
        text: '这条长任务无法停止：模块没有接中断信号，只能等它运行结束。',
      });
    }
  });

  it('★★ not-running：用户说已结束，agent 带状态口径（不知道口径时原样）', () => {
    expect(stopVerdictOf({ kind: 'not-running', status: 'ok' }, 'user')).toEqual({
      ok: false,
      stopped: false,
      text: '这条任务已经结束，不能再停。',
    });
    expect(stopVerdictOf({ kind: 'not-running', status: 'stopped' }, 'agent')).toEqual({
      ok: false,
      stopped: false,
      text: '这条长任务已不在运行（已停止），未重复执行。',
    });
    expect(stopVerdictOf({ kind: 'not-running', status: 'paused' as never }, 'agent')).toEqual({
      ok: false,
      stopped: false,
      text: '这条长任务已不在运行（paused），未重复执行。',
    });
  });

  it('★ 状态口径表覆盖六种态，未知态原样返回', () => {
    expect(longTaskStatusWord('running')).toBe('运行中');
    expect(longTaskStatusWord('stopping')).toBe('停止中');
    expect(longTaskStatusWord('needs-human')).toBe('待处理');
    expect(longTaskStatusWord('stopped')).toBe('已停止');
    expect(longTaskStatusWord('ok')).toBe('已完成');
    expect(longTaskStatusWord('failed')).toBe('失败');
    expect(longTaskStatusWord('paused')).toBe('paused');
  });
});
