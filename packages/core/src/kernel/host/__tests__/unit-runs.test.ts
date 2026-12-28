import { describe, expect, it, vi } from 'vitest';
import {
  answerRouteOf,
  createLongTaskHost,
  longTaskStageById,
  recheckRouteOf,
  runsRouteOf,
  seenRouteOf,
  stopRouteOf,
} from '@dsh-workbench/shared/host';
import type {
  HumanWaitPort,
  HumanWaitResult,
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageContext,
  LongTaskStageWait,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
  LongTaskTreeRuns,
  UnitMountResult,
} from '@dsh-workbench/shared/host';
import { withRunsRoute } from '../unit-runs';
import { facadeOf, snapshotOf, stageOf } from '../../../shared/api/host/__tests__/long-task-fixtures';

const WAIT_AT = '2026-12-01T02:00:00.000Z';

function mountResult(): UnitMountResult {
  return {
    routes: { 'unit/ping': () => ({ ok: true }) },
    registerTools: () => [],
  };
}

function actionOf(result: UnitMountResult, resource: string): (payload: unknown) => unknown {
  const action = (result.actions ?? []).find((item) => item.resource === resource);
  if (action === undefined) throw new Error('没有 ' + resource + ' 这条动作');
  return action.handle;
}

function waitOf(over: Partial<LongTaskStageWait> = {}): LongTaskStageWait {
  return {
    mode: 'auto',
    timedOut: false,
    checking: false,
    checks: 0,
    since: WAIT_AT,
    idleSince: WAIT_AT,
    timeoutMs: 10000,
    ...over,
  };
}

function waitingOf(over: Partial<LongTaskStage> = {}): LongTaskStage {
  return stageOf({
    id: 'gray',
    title: '灰度',
    state: 'waiting',
    intervention: { title: '确认', fields: [{ key: 'who', label: '谁', required: true }] },
    resumable: true,
    answerable: true,
    ...over,
  });
}

function humanOf(ctx: LongTaskStageContext<unknown>): HumanWaitPort {
  if (ctx.human === undefined) throw new Error('阶段没有等待端口');
  return ctx.human;
}

function treeOf(
  scope: string,
  stages: LongTaskTreeDefinition<unknown>['stages'],
): { readonly registry: LongTaskTreeRegistry; readonly facade: LongTaskTreeRuns; dispose(): void } {
  const box = createLongTaskHost({ scope, unit: 'unit', bump: () => {} });
  const registry = box.host.define({ key: 'release', stoppable: true, stages });
  return { registry, facade: box.host.runs(), dispose: () => box.dispose() };
}

function stageOfSnapshot(snapshot: LongTaskSnapshot | null, id = 'gray'): LongTaskStage | undefined {
  return snapshot === null ? undefined : (longTaskStageById(snapshot.stages, id) ?? undefined);
}

async function drainUntil(ready: () => boolean, limit = 500): Promise<void> {
  for (let step = 0; step < limit; step += 1) {
    if (ready()) return;
    await Promise.resolve();
  }
  throw new Error('条件没有在预定步数内成立');
}

function settleOf(runs: LongTaskTreeRegistry): Promise<LongTaskSnapshot> {
  return new Promise((resolve) => {
    const off = runs.onChange((change) => {
      if (change.kind !== 'settle') return;
      off();
      resolve(change.snapshot);
    });
  });
}

describe('withRunsRoute：阶段树的读口与动作', () => {
  it('★★ 读路由按 path 回快照；空 path 回空', () => {
    const snapshot = snapshotOf();
    const facade = facadeOf([snapshot], { current: (workspace) => (workspace === '/w/a' ? [snapshot] : []) });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    const read = mounted.routes[runsRouteOf('unit')];
    expect(read?.(new URLSearchParams('path=/w/a'))).toEqual({ ok: true, runs: [snapshot] });
    expect(read?.(new URLSearchParams())).toEqual({ ok: true, runs: [] });
  });

  it('★★ 停止：带工作区且 stoppableOf 才发；stopping 不发', () => {
    const stopped: string[] = [];
    const facade = facadeOf([snapshotOf()], {
      stop: (id) => {
        stopped.push(id);
        return true;
      },
      stoppableOf: () => true,
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    const handle = actionOf(mounted, stopRouteOf('unit'));
    expect(handle({ id: 'run-1', workspace: '/w/a' })).toEqual({ ok: true, stopped: true });
    expect(stopped).toEqual(['run-1']);
    const closed = facadeOf([snapshotOf({ status: 'stopping' })], { stoppableOf: () => true });
    expect(
      actionOf(withRunsRoute(mountResult(), 'unit', closed), stopRouteOf('unit'))({
        id: 'run-1',
        workspace: '/w/a',
      }),
    ).toEqual({
      ok: false,
      text: '这条任务正在停止，等它结束后再试。',
    });
  });

  it('★★ 停止：根工作区可停子目录里的任务', () => {
    const stopped: string[] = [];
    const facade = facadeOf([snapshotOf({ workspace: '/w/a/sub' })], {
      stoppableOf: () => true,
      stop: (id) => {
        stopped.push(id);
        return true;
      },
    });
    const handle = actionOf(withRunsRoute(mountResult(), 'unit', facade), stopRouteOf('unit'));
    expect(handle({ id: 'run-1', workspace: '/w/a' })).toEqual({ ok: true, stopped: true });
    expect(stopped).toEqual(['run-1']);
  });

  it('★★ 停止：缺 id / 没有这条任务保持原句；缺工作区 / 外区 / 不可停 / 已结束明确拒绝', () => {
    const never: string[] = [];
    const facade = facadeOf([snapshotOf({ target: 'env-prod' })], {
      stoppableOf: () => false,
      stop: (id) => {
        never.push(id);
        return true;
      },
    });
    const handle = actionOf(withRunsRoute(mountResult(), 'unit', facade), stopRouteOf('unit'));
    expect(handle({ id: 'run-1' })).toEqual({
      ok: false,
      text: '这条长任务不在当前工作区（位于 /w/a），未执行停止。',
    });
    expect(handle({ id: 'run-1', workspace: '' })).toEqual({
      ok: false,
      text: '这条长任务不在当前工作区（位于 /w/a），未执行停止。',
    });
    expect(handle({ workspace: '/w/a' })).toEqual({
      ok: false,
      text: '没有指明要停哪一趟，请重试。',
    });
    expect(handle({ id: 'run-9', workspace: '/w/a' })).toEqual({
      ok: false,
      text: '没有这条任务，列表可能已经变化。请重新打开面板。',
    });
    expect(handle({ id: 'run-1', workspace: '/w/a' })).toEqual({
      ok: false,
      text: '这条长任务无法停止：模块没有接中断信号，只能等它运行结束。',
    });
    expect(never).toEqual([]);
    const outside = facadeOf([snapshotOf({ workspace: '/w/b' })], { stoppableOf: () => true });
    expect(
      actionOf(withRunsRoute(mountResult(), 'unit', outside), stopRouteOf('unit'))({
        id: 'run-1',
        workspace: '/w/a',
      }),
    ).toEqual({
      ok: false,
      text: '这条长任务不在当前工作区（位于 /w/b），未执行停止。',
    });
    const ended = facadeOf([snapshotOf({ status: 'ok' })], {
      stoppableOf: () => true,
      stop: () => false,
    });
    expect(
      actionOf(withRunsRoute(mountResult(), 'unit', ended), stopRouteOf('unit'))({
        id: 'run-1',
        workspace: '/w/a',
      }),
    ).toEqual({ ok: false, text: '这条任务已经结束，不能再停。' });
  });

  it('★★ seen 只有收尾后才成', () => {
    const facade = facadeOf([snapshotOf()], {
      seen: (id) => id === 'run-1',
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    expect(actionOf(mounted, seenRouteOf('unit'))({ id: 'run-1' })).toEqual({ ok: true, seen: true });
    const running = facadeOf([snapshotOf()]);
    expect(actionOf(withRunsRoute(mountResult(), 'unit', running), seenRouteOf('unit'))({ id: 'run-1' })).toEqual({
      ok: false,
      text: '这条任务还在运行，结束后才能标记为已查看。',
    });
  });

  it('★★ check：旧节点回落 handlers.recheck，返回 unknown', async () => {
    const checked: string[] = [];
    const facade = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf()] })], {
      recheck: (_id, stageId) => {
        checked.push(stageId);
        return true;
      },
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    const handle = actionOf(mounted, recheckRouteOf('unit'));
    await expect(handle({ id: 'run-1', stageId: 'gray', intent: 'check' })).resolves.toEqual({
      ok: true,
      result: 'unknown',
    });
    await expect(handle({ id: 'run-1', stageId: 'gray' })).resolves.toEqual({ ok: true, result: 'unknown' });
    expect(checked).toEqual(['gray', 'gray']);
    await expect(handle({ id: 'run-1', stageId: 'nope' })).resolves.toEqual({
      ok: false,
      text: '没有这一步，树可能已经变化。',
    });
    const closed = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf({ resumable: false })] })]);
    await expect(
      actionOf(withRunsRoute(mountResult(), 'unit', closed), recheckRouteOf('unit'))({
        id: 'run-1',
        stageId: 'gray',
        intent: 'check',
      }),
    ).resolves.toEqual({
      ok: false,
      text: '这一步没有复查入口，模块没有提供复查处理。',
    });
  });

  it('★★ check：wait 节点透传 probe 结果（resumed / no / checking / unavailable）', async () => {
    const stages = [waitingOf({ wait: waitOf() })];
    const relay = async (probe: LongTaskTreeRuns['probe']): Promise<unknown> => {
      const mounted = withRunsRoute(mountResult(), 'unit', facadeOf([snapshotOf({ status: 'needs-human', stages })], { probe }));
      return actionOf(mounted, recheckRouteOf('unit'))({ id: 'run-1', stageId: 'gray', intent: 'check' });
    };
    await expect(relay(() => 'resumed')).resolves.toEqual({ ok: true, result: 'resumed' });
    await expect(relay(() => 'no')).resolves.toEqual({ ok: true, result: 'no' });
    await expect(relay(() => 'checking')).resolves.toEqual({ ok: true, result: 'checking' });
    await expect(relay(() => 'unavailable')).resolves.toEqual({ ok: true, result: 'unavailable' });
  });

  it('★★ check：probe 为 null / 没实现 / 抛错都回 ok: false', async () => {
    const stages = [waitingOf({ wait: waitOf() })];
    const run = (probe?: LongTaskTreeRuns['probe']): Promise<unknown> => {
      const facade =
        probe === undefined
          ? facadeOf([snapshotOf({ status: 'needs-human', stages })])
          : facadeOf([snapshotOf({ status: 'needs-human', stages })], { probe });
      const mounted = withRunsRoute(mountResult(), 'unit', facade);
      return Promise.resolve(actionOf(mounted, recheckRouteOf('unit'))({ id: 'run-1', stageId: 'gray', intent: 'check' }));
    };
    await expect(run()).resolves.toEqual({ ok: false, text: '这一步已经不在等待，复查没有发出去。' });
    await expect(run(() => null)).resolves.toEqual({ ok: false, text: '这一步已经不在等待，复查没有发出去。' });
    await expect(
      run(() => {
        throw new Error('boom');
      }),
    ).resolves.toEqual({ ok: false, text: '复查失败，稍后再试。' });
    await expect(run(() => Promise.reject(new Error('boom')))).resolves.toEqual({
      ok: false,
      text: '复查失败，稍后再试。',
    });
  });

  it('★★ check 的等待上限：探针先结算就清理定时器', async () => {
    vi.useFakeTimers();
    try {
      const facade = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf({ wait: waitOf() })] })], {
        probe: () => Promise.resolve('no' as const),
      });
      const mounted = withRunsRoute(mountResult(), 'unit', facade);
      await expect(
        actionOf(mounted, recheckRouteOf('unit'))({ id: 'run-1', stageId: 'gray', intent: 'check' }),
      ).resolves.toEqual({ ok: true, result: 'no' });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★ check 的等待上限：到 recheckCap 返回 checking，返回后不再有定时器', async () => {
    vi.useFakeTimers();
    try {
      const facade = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf({ wait: waitOf({ timeoutMs: 3000 }) })] })], {
        probe: () => new Promise<never>(() => undefined),
      });
      const mounted = withRunsRoute(mountResult(), 'unit', facade);
      const pending = actionOf(mounted, recheckRouteOf('unit'))({ id: 'run-1', stageId: 'gray', intent: 'check' });
      expect(vi.getTimerCount()).toBe(1);
      let settled = false;
      void Promise.resolve(pending).then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(2749);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toEqual({ ok: true, result: 'checking' });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('★★ confirm：有 wait 且无 fields → resumed(user)', async () => {
    const tree = treeOf('unit-runs-confirm-auto', [
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, { check: () => false });
        },
      },
    ]);
    try {
      const settled = settleOf(tree.registry);
      const started = tree.registry.start({ workspace: '/w/a', target: 'release' });
      await drainUntil(() => stageOfSnapshot(tree.facade.snapshot(started.id))?.state === 'waiting');
      const mounted = withRunsRoute(mountResult(), 'unit', tree.facade);
      await expect(
        actionOf(mounted, recheckRouteOf('unit'))({ id: started.id, stageId: 'gray', intent: 'confirm' }),
      ).resolves.toEqual({ ok: true, resumed: true });
      const done = await settled;
      expect(done.status).toBe('ok');
      expect(done.waitStats).toMatchObject({ autoEntries: 1, userResumes: 1 });
    } finally {
      tree.dispose();
    }
  });

  it('★★ confirm：有 fields / 不在等待 / 旧节点都拒', async () => {
    let confirmed = false;
    const fields = facadeOf(
      [
        snapshotOf({
          status: 'needs-human',
          stages: [
            waitingOf({
              wait: waitOf({ mode: 'manual' }),
              intervention: { title: '确认', fields: [{ key: 'code', label: '验证码', required: true }] },
            }),
          ],
        }),
      ],
      {
        confirm: () => {
          confirmed = true;
          return true;
        },
      },
    );
    const fieldsHandle = actionOf(withRunsRoute(mountResult(), 'unit', fields), recheckRouteOf('unit'));
    await expect(fieldsHandle({ id: 'run-1', stageId: 'gray', intent: 'confirm' })).resolves.toEqual({
      ok: false,
      text: '这一步要先交回执才能继续，不能按「我已处理」。',
    });
    expect(confirmed).toBe(false);
    const running = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf({ state: 'running', wait: waitOf() })] })]);
    await expect(
      actionOf(withRunsRoute(mountResult(), 'unit', running), recheckRouteOf('unit'))({
        id: 'run-1',
        stageId: 'gray',
        intent: 'confirm',
      }),
    ).resolves.toEqual({ ok: false, text: '这一步不在等待，不能再按「我已处理」。' });
    const old = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf({ resumable: true })] })]);
    await expect(
      actionOf(withRunsRoute(mountResult(), 'unit', old), recheckRouteOf('unit'))({
        id: 'run-1',
        stageId: 'gray',
        intent: 'confirm',
      }),
    ).resolves.toEqual({ ok: false, text: '这一步不能按「我已处理」，只能复查。' });
  });

  it('★★ stopping / 已结束：两种 intent 都拒', async () => {
    const stages = [waitingOf({ wait: waitOf() })];
    const stopping = actionOf(
      withRunsRoute(mountResult(), 'unit', facadeOf([snapshotOf({ status: 'stopping', stages })])),
      recheckRouteOf('unit'),
    );
    await expect(stopping({ id: 'run-1', stageId: 'gray', intent: 'check' })).resolves.toEqual({
      ok: false,
      text: '这条任务正在停止，等它结束后再试。',
    });
    await expect(stopping({ id: 'run-1', stageId: 'gray', intent: 'confirm' })).resolves.toEqual({
      ok: false,
      text: '这条任务正在停止，等它结束后再试。',
    });
    for (const status of ['ok', 'stopped'] as const) {
      const handle = actionOf(
        withRunsRoute(mountResult(), 'unit', facadeOf([snapshotOf({ status, stages })])),
        recheckRouteOf('unit'),
      );
      await expect(handle({ id: 'run-1', stageId: 'gray', intent: 'check' })).resolves.toEqual({
        ok: false,
        text: '这条任务已经结束，不能再复查。',
      });
      await expect(handle({ id: 'run-1', stageId: 'gray', intent: 'confirm' })).resolves.toEqual({
        ok: false,
        text: '这条任务已经结束，不能再按「我已处理」。',
      });
    }
  });

  it('★★ 引擎：auto 探针为真 → resumed；为假 → no', async () => {
    let waitResult: HumanWaitResult | undefined;
    const resumed = treeOf('unit-runs-engine-probe-true', [
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          let calls = 0;
          waitResult = await humanOf(ctx).wait(
            { title: '确认发布', hint: '灰度 10%' },
            {
              check: () => {
                calls += 1;
                return calls > 1;
              },
            },
          );
        },
      },
    ]);
    try {
      const settled = settleOf(resumed.registry);
      const started = resumed.registry.start({ workspace: '/w/a', target: 'release' });
      await drainUntil(() => stageOfSnapshot(resumed.facade.snapshot(started.id))?.state === 'waiting');
      const mounted = withRunsRoute(mountResult(), 'unit', resumed.facade);
      await expect(
        actionOf(mounted, recheckRouteOf('unit'))({ id: started.id, stageId: 'gray', intent: 'check' }),
      ).resolves.toEqual({ ok: true, result: 'resumed' });
      const done = await settled;
      expect(waitResult).toEqual({ resumed: 'probe' });
      expect(done.waitStats).toMatchObject({ probeResumes: 1 });
    } finally {
      resumed.dispose();
    }
    const missed = treeOf('unit-runs-engine-probe-no', [
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, { check: () => false });
        },
      },
    ]);
    try {
      const settled = settleOf(missed.registry);
      const started = missed.registry.start({ workspace: '/w/a', target: 'release' });
      await drainUntil(() => stageOfSnapshot(missed.facade.snapshot(started.id))?.state === 'waiting');
      const mounted = withRunsRoute(mountResult(), 'unit', missed.facade);
      await expect(
        actionOf(mounted, recheckRouteOf('unit'))({ id: started.id, stageId: 'gray', intent: 'check' }),
      ).resolves.toEqual({ ok: true, result: 'no' });
      expect(stageOfSnapshot(missed.facade.snapshot(started.id))?.wait?.lastCheckResult).toBe('no');
      missed.registry.stop(started.id);
      await settled;
    } finally {
      missed.dispose();
    }
  });

  it('★★ 引擎：单飞时人工复查返回 checking', async () => {
    const release: Array<(value: boolean) => void> = [];
    const tree = treeOf('unit-runs-engine-probe-single', [
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          let calls = 0;
          await humanOf(ctx).wait(
            { title: '确认发布', hint: '灰度 10%' },
            {
              check: () => {
                calls += 1;
                if (calls === 1) return false;
                return new Promise<boolean>((resolve) => {
                  release.push(resolve);
                });
              },
            },
          );
        },
      },
    ]);
    try {
      const settled = settleOf(tree.registry);
      const started = tree.registry.start({ workspace: '/w/a', target: 'release' });
      await drainUntil(() => stageOfSnapshot(tree.facade.snapshot(started.id))?.state === 'waiting');
      const mounted = withRunsRoute(mountResult(), 'unit', tree.facade);
      const handle = actionOf(mounted, recheckRouteOf('unit'));
      const first = handle({ id: started.id, stageId: 'gray', intent: 'check' });
      await drainUntil(() => release.length === 1);
      await expect(handle({ id: started.id, stageId: 'gray', intent: 'check' })).resolves.toEqual({
        ok: true,
        result: 'checking',
      });
      release[0]?.(false);
      await expect(first).resolves.toEqual({ ok: true, result: 'no' });
      tree.registry.stop(started.id);
      await settled;
    } finally {
      tree.dispose();
    }
  });

  it('★★ 引擎：纯手动 wait 的 check 返回 unavailable', async () => {
    const tree = treeOf('unit-runs-engine-probe-manual', [
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
        },
      },
    ]);
    try {
      const settled = settleOf(tree.registry);
      const started = tree.registry.start({ workspace: '/w/a', target: 'release' });
      await drainUntil(() => stageOfSnapshot(tree.facade.snapshot(started.id))?.state === 'waiting');
      const mounted = withRunsRoute(mountResult(), 'unit', tree.facade);
      await expect(
        actionOf(mounted, recheckRouteOf('unit'))({ id: started.id, stageId: 'gray', intent: 'check' }),
      ).resolves.toEqual({ ok: true, result: 'unavailable' });
      tree.registry.stop(started.id);
      await settled;
    } finally {
      tree.dispose();
    }
  });

  it('★★ 引擎：停着与收尾后的 probe / confirm 直接拒绝', async () => {
    const tree = treeOf('unit-runs-engine-guard', [
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
        },
      },
    ]);
    try {
      const settled = settleOf(tree.registry);
      const started = tree.registry.start({ workspace: '/w/a', target: 'release' });
      await drainUntil(() => stageOfSnapshot(tree.facade.snapshot(started.id))?.state === 'waiting');
      tree.registry.stop(started.id);
      expect(tree.facade.probe?.(started.id, 'gray')).toBeNull();
      expect(tree.facade.confirm?.(started.id, 'gray')).toBe(false);
      await settled;
      expect(tree.facade.probe?.(started.id, 'gray')).toBeNull();
      expect(tree.facade.confirm?.(started.id, 'gray')).toBe(false);
    } finally {
      tree.dispose();
    }
  });

  it('★★ answer 带 stageId 与 values；必填项不齐拒绝', () => {
    const answered: Array<Readonly<Record<string, string>>> = [];
    const facade = facadeOf([snapshotOf({ status: 'needs-human', stages: [waitingOf()] })], {
      answer: (_id, _stageId, values) => {
        answered.push(values);
        return true;
      },
    });
    const mounted = withRunsRoute(mountResult(), 'unit', facade);
    const handle = actionOf(mounted, answerRouteOf('unit'));
    expect(handle({ id: 'run-1', stageId: 'gray', values: { who: 'a' } })).toEqual({ ok: true, answered: true });
    expect(answered).toEqual([{ who: 'a' }]);
    expect(handle({ id: 'run-1', stageId: 'gray', values: {} })).toEqual({
      ok: false,
      text: '回执未提交，还差必填项：谁。',
    });
  });
});
