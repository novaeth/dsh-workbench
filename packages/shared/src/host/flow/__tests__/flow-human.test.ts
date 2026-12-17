import { describe, expect, it } from 'vitest';
import type {
  LongTaskSnapshot,
  LongTaskStageSpec,
  LongTaskTreeRegistry,
} from '../../../contract/long-task/tree.js';
import type { HumanWaitPort } from '../../../contract/long-task/wait.js';
import { HumanWaitUnavailableError, waitForHuman } from '../../../contract/long-task/wait.js';
import { createLongTaskHost } from '../../unit/long-task-host.js';
import { createLongTaskTreeRegistry } from '../../unit/long-task-tree.js';
import { createFlowTask } from '../create.js';
import { flowInto } from '../into.js';
import { createFlowHost } from '../kit.js';
import { createFlowActionRegistry } from '../run.js';
import type { FlowAction, FlowActionRegistry, FlowDefinition, FlowStepEvent } from '../types.js';

function clockOf(): () => string {
  let at = Date.parse('2026-12-01T02:00:00.000Z');
  return () => {
    const value = new Date(at).toISOString();
    at += 1000;
    return value;
  };
}

function idsOf(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return 'run-' + String(n);
  };
}

function actionsOf(entries: Readonly<Record<string, FlowAction>>): FlowActionRegistry {
  const actions = createFlowActionRegistry();
  for (const [name, action] of Object.entries(entries)) actions.register(name, action);
  return actions;
}

function humanOf(ctx: { readonly human?: HumanWaitPort | undefined }): HumanWaitPort {
  if (ctx.human === undefined) throw new Error('阶段没有等待端口');
  return ctx.human;
}

function reasonOf(error: unknown): string | undefined {
  return error instanceof HumanWaitUnavailableError ? error.reason : undefined;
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

function harness(stages: readonly LongTaskStageSpec[]): {
  readonly runs: LongTaskTreeRegistry;
  readonly settle: Promise<LongTaskSnapshot>;
  readonly started: LongTaskSnapshot;
} {
  const runs = createLongTaskTreeRegistry(
    { key: 'release', stoppable: true, stages },
    { now: clockOf(), nextId: idsOf() },
  );
  const settle = settleOf(runs);
  const started = runs.start({ workspace: '/w/a', target: 'release' });
  return { runs, settle, started };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  throw new Error('等待超时');
}

describe('flow 端口：普通步骤、嵌套与子组', () => {
  it('★★ 普通步骤：动作拿到绑定当前步骤的端口，等待落在那个子节点', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [{ id: 'confirm', title: '确认', action: 'confirm' }],
    };
    const actions = actionsOf({
      confirm: async (_input, ctx) => {
        await waitForHuman(ctx, { title: '确认发布', hint: '灰度 10%' }, {});
        return {};
      },
    });
    const { runs, settle, started } = harness([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          await flowInto(ctx, flow, { actions, host: createFlowHost() });
        },
      },
    ]);
    await waitFor(() => runs.snapshot(started.id)?.status === 'needs-human');
    const waiting = runs.snapshot(started.id);
    const child = waiting?.stages[0]?.children[0];
    expect(waiting?.stages[0]?.state).toBe('waiting');
    expect(child?.id).toBe('release.confirm');
    expect(child?.state).toBe('waiting');
    expect(child?.intervention?.hint).toBe('灰度 10%');
    expect(child?.wait).toMatchObject({ mode: 'manual', timedOut: false });
    expect(runs.confirm?.(started.id, 'release.confirm')).toBe(true);
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.children[0]?.state).toBe('done');
  });

  it('★★ 嵌套：子流程里的等待落在内层步骤，bind 路径带两层前缀', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [
        {
          id: 'merge',
          title: '合并',
          flow: {
            id: 'merge',
            title: '合并',
            steps: [{ id: 'write', title: '写', action: 'write' }],
          },
        },
      ],
    };
    const actions = actionsOf({
      write: async (_input, ctx) => {
        await waitForHuman(ctx, { title: '确认写入', hint: '看下 diff' }, {});
        return {};
      },
    });
    const { runs, settle, started } = harness([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          await flowInto(ctx, flow, { actions, host: createFlowHost() });
        },
      },
    ]);
    await waitFor(() => runs.snapshot(started.id)?.status === 'needs-human');
    const waiting = runs.snapshot(started.id);
    const inner = waiting?.stages[0]?.children[0]?.children[0];
    expect(inner?.id).toBe('release.merge.write');
    expect(inner?.state).toBe('waiting');
    expect(runs.confirm?.(started.id, 'release.merge.write')).toBe(true);
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.children[0]?.state).toBe('done');
    expect(done.stages[0]?.children[0]?.children[0]?.state).toBe('done');
  });

  it('★★ ctx.child 子组：端口绑定子组完整 id，等待落在组节点', async () => {
    const { runs, settle, started } = harness([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const group = ctx.child('group', '一组');
          group.enter();
          await humanOf(group).wait({ title: '等子组', hint: '整组一起等' }, {});
          group.done();
        },
      },
    ]);
    await waitFor(() => runs.snapshot(started.id)?.status === 'needs-human');
    const group = runs.snapshot(started.id)?.stages[0]?.children[0];
    expect(group?.id).toBe('release.group');
    expect(group?.state).toBe('waiting');
    expect(group?.wait).toMatchObject({ mode: 'manual' });
    expect(runs.confirm?.(started.id, 'release.group')).toBe(true);
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.children[0]?.state).toBe('done');
  });

  it('★★ createFlowTask：阶段自动拿到端口，等待落在 flow.<step>', async () => {
    const flowHost = createFlowHost();
    const longTasks = createLongTaskHost({ scope: 'test', unit: 'flow-human', bump: () => {} });
    const actions = flowHost.createActions();
    actions.register('gate', async (_input, ctx) => {
      await waitForHuman(ctx, { title: '等人', hint: '点一下继续' }, {});
      return 'ok';
    });
    const task = createFlowTask({
      key: 'human-task',
      flow: {
        id: 'human-task',
        title: '等一次',
        steps: [{ id: 'gate', title: '等', action: 'gate' }],
      },
      actions,
      flowHost,
      longTasks: longTasks.host,
      tool: { name: 'run', description: '跑一遍' },
    });
    const settle = settleOf(task.runs);
    const started = task.start({ workspace: '/w/a' });
    await waitFor(() => task.runs.snapshot(started.id)?.status === 'needs-human');
    const child = task.runs.snapshot(started.id)?.stages[0]?.children[0];
    expect(child?.id).toBe('flow.gate');
    expect(child?.state).toBe('waiting');
    expect(task.runs.confirm?.(started.id, 'flow.gate')).toBe(true);
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.children[0]?.state).toBe('done');
    longTasks.dispose();
  });
});

describe('flow 端口：硬边界与纯数据', () => {
  it('★★ forEach：端口拒绝，wait 抛 forEach，bind 返回自身', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [
        {
          id: 'each',
          title: '逐项',
          action: 'each',
          forEach: { over: { $lit: [1] }, as: 'item', max: 5 },
        },
      ],
    };
    let same: boolean | undefined;
    let reason: string | undefined;
    let stepId: string | undefined;
    const actions = actionsOf({
      each: async (_input, ctx) => {
        const human = humanOf(ctx);
        same = human.bind('child') === human;
        stepId = ctx.stepId;
        try {
          await human.wait({ title: '等', hint: 'forEach 里不能等' }, {});
        } catch (error) {
          reason = reasonOf(error);
        }
        return {};
      },
    });
    const { settle } = harness([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          await flowInto(ctx, flow, { actions, host: createFlowHost() });
        },
      },
    ]);
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(stepId).toBe('each[0]');
    expect(same).toBe(true);
    expect(reason).toBe('forEach');
    expect(done.stages[0]?.children[0]?.state).toBe('done');
  });

  it('★★ 裸 flow.run：没有端口，waitForHuman 抛 no-bridge', async () => {
    let hadHuman: boolean | undefined;
    const actions = actionsOf({
      gate: async (_input, ctx) => {
        hadHuman = ctx.human !== undefined;
        await waitForHuman(ctx, { title: '等', hint: '没有桥就等不了' }, {});
        return {};
      },
    });
    const result = await createFlowHost().run({
      flow: { id: 'release', title: '发布', steps: [{ id: 'gate', title: '等', action: 'gate' }] },
      input: {},
      actions,
      signal: new AbortController().signal,
      runId: 'run-1',
      workspace: '/w/a',
      onStep: () => {},
    });
    expect(hadHuman).toBe(false);
    expect(result.status).toBe('failed');
    expect(result.failedStep).toBe('gate');
    expect(result.error).toBeInstanceOf(HumanWaitUnavailableError);
    expect(reasonOf(result.error)).toBe('no-bridge');
  });

  it('★★ 自塞 human：bind 到当前路径以外，wait 抛 unknown-step', async () => {
    let reason: string | undefined;
    const actions = actionsOf({
      gate: async (_input, ctx) => {
        try {
          await humanOf(ctx).bind('ghost').wait({ title: '等', hint: '绑到不存在的步骤' }, {});
        } catch (error) {
          reason = reasonOf(error);
        }
        return {};
      },
    });
    const { settle } = harness([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          await flowInto(ctx, { id: 'release', title: '发布', steps: [{ id: 'gate', action: 'gate' }] }, {
            actions,
            host: createFlowHost(),
          });
        },
      },
    ]);
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(reason).toBe('unknown-step');
  });

  it('★★ 端口是唯一状态写者：动作上下文没有推进子节点的口', async () => {
    let seen: string[] = [];
    const actions = actionsOf({
      gate: async (_input, ctx) => {
        seen = Object.keys(ctx).sort();
        return {};
      },
    });
    const result = await createFlowHost().run({
      flow: { id: 'release', title: '发布', steps: [{ id: 'gate', action: 'gate' }] },
      input: {},
      actions,
      signal: new AbortController().signal,
      runId: 'run-1',
      workspace: '/w/a',
      onStep: () => {},
    });
    expect(result.status).toBe('ok');
    expect(seen).toEqual(['log', 'login', 'need', 'runId', 'signal', 'stepId', 'workspace']);
  });

  it('★★ 事件仍是纯数据：步骤事件可 JSON 往返，不带函数', async () => {
    const events: FlowStepEvent[] = [];
    const actions = actionsOf({
      first: async (_input, ctx) => {
        ctx.log('一行日志');
        return { ok: true };
      },
      second: async () => 'done',
    });
    const result = await createFlowHost().run({
      flow: {
        id: 'release',
        title: '发布',
        steps: [
          { id: 'first', title: '一', action: 'first' },
          { id: 'second', title: '二', action: 'second' },
        ],
      },
      input: {},
      actions,
      signal: new AbortController().signal,
      runId: 'run-1',
      workspace: '/w/a',
      onStep: (event) => events.push(event),
    });
    expect(result.status).toBe('ok');
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(Object.values(event).some((value) => typeof value === 'function')).toBe(false);
      expect(JSON.parse(JSON.stringify(event))).toEqual(event);
    }
    expect(events.map((event) => event.status)).toContain('ok');
  });
});
