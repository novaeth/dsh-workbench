import { describe, expect, it } from 'vitest';
import type { LongTaskSnapshot, LongTaskStageSpec, LongTaskTreeRegistry } from '../../../contract/long-task/tree.js';
import { createLongTaskTreeRegistry } from '../../unit/long-task-tree.js';
import { flowInto } from '../into.js';
import { createFlowHost } from '../kit.js';
import { createFlowActionRegistry } from '../run.js';
import type { FlowAction, FlowActionRegistry, FlowDefinition } from '../types.js';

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

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function actionsOf(entries: Readonly<Record<string, FlowAction>>): FlowActionRegistry {
  const actions = createFlowActionRegistry();
  for (const [name, action] of Object.entries(entries)) actions.register(name, action);
  return actions;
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
  for (let i = 0; i < 50; i += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  throw new Error('等待超时');
}

describe('flowInto：flow 的步骤挂成阶段的子节点', () => {
  it('★★ 顺序步骤：每个 step 一个子节点，路径带父前缀', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [
        { id: 'build', title: '构建', action: 'build' },
        { id: 'ship', title: '发布', action: 'ship' },
      ],
    };
    const actions = actionsOf({ build: async () => ({}), ship: async () => ({}) });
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
    const stage = done.stages[0];
    expect(done.status).toBe('ok');
    expect(stage?.state).toBe('done');
    expect(stage?.children.map((child) => child.id)).toEqual(['release.build', 'release.ship']);
    expect(stage?.children.map((child) => child.state)).toEqual(['done', 'done']);
    expect(done.progress).toEqual({ done: 2, total: 2 });
  });

  it('★★ 子流程：组节点下再缩进，叶子进度只数最内层', async () => {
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
            steps: [
              { id: 'read', title: '读', action: 'read' },
              { id: 'write', title: '写', action: 'write' },
            ],
          },
        },
        { id: 'notify', title: '通知', action: 'notify' },
      ],
    };
    const actions = actionsOf({
      read: async () => ({}),
      write: async () => ({}),
      notify: async () => ({}),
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
    const stage = done.stages[0];
    expect(done.status).toBe('ok');
    expect(stage?.children.map((child) => child.id)).toEqual(['release.merge', 'release.notify']);
    expect(stage?.children[0]?.children.map((child) => child.id)).toEqual([
      'release.merge.read',
      'release.merge.write',
    ]);
    expect(stage?.children[0]?.children.map((child) => child.state)).toEqual(['done', 'done']);
    expect(done.progress).toEqual({ done: 3, total: 3 });
  });

  it('★★ 流程失败：失败事件落在具体子节点，父阶段拿到 why', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [
        { id: 'build', title: '构建', action: 'build' },
        { id: 'ship', title: '发布', action: 'ship' },
      ],
    };
    const actions = actionsOf({
      build: async () => ({}),
      ship: async () => {
        throw new Error('boom');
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
    const stage = done.stages[0];
    expect(done.status).toBe('failed');
    expect(stage?.state).toBe('failed');
    expect(stage?.children[0]?.state).toBe('done');
    expect(stage?.children[1]?.state).toBe('failed');
    expect(stage?.children[1]?.why).toBe('boom');
    expect(stage?.why).toBe('boom');
  });

  it('★★ 流程停在 needs-human：表单落在那个子节点，流程还可继续', async () => {
    const gate = deferred();
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [{ id: 'confirm', title: '确认', action: 'confirm' }],
    };
    const actions = actionsOf({
      confirm: async (_input, ctx) => {
        ctx.need({ title: '确认发布', hint: '灰度 10%' });
        await gate.promise;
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
    expect(child?.state).toBe('waiting');
    expect(child?.intervention?.title).toBe('确认发布');
    gate.resolve();
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.children[0]?.state).toBe('done');
  });

  it('★★ needs-login 翻成等待 + open-url 动作，不再是独立状态', async () => {
    const gate = deferred();
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [{ id: 'login', title: '登录', action: 'login' }],
    };
    const actions = actionsOf({
      login: async (_input, ctx) => {
        ctx.login('https://example.test/login');
        await gate.promise;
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
    expect(child?.state).toBe('waiting');
    expect(child?.intervention?.actions?.[0]).toMatchObject({
      kind: 'open-url',
      url: 'https://example.test/login',
    });
    gate.resolve();
    const done = await settle;
    expect(done.status).toBe('ok');
  });

  it('★★ 停止：signal 传进动作，流程返回 stopped，当前子节点停在这里', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [{ id: 'wait', title: '等', action: 'wait' }],
    };
    const actions = actionsOf({
      wait: async (_input, ctx) => {
        await new Promise<void>((_resolve, reject) => {
          const abort = (): void => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          };
          if (ctx.signal.aborted) {
            abort();
            return;
          }
          ctx.signal.addEventListener('abort', abort);
        });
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
    await waitFor(() => runs.snapshot(started.id)?.stages[0]?.children[0]?.state === 'running');
    expect(runs.stop(started.id)).toBe(true);
    const done = await settle;
    expect(done.status).toBe('stopped');
    expect(done.stages[0]?.state).toBe('stopped');
    expect(done.stages[0]?.children[0]?.state).toBe('stopped');
  });
});

describe('flowInto：跳过、重试与边界', () => {
  it('★★ when 为 false：子节点 skipped，后面的继续', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [
        {
          id: 'skip',
          title: '跳过',
          action: 'never',
          when: { $eq: [{ $lit: 1 }, { $lit: 2 }] },
        },
        { id: 'run', title: '跑', action: 'run' },
      ],
    };
    const actions = actionsOf({ never: async () => ({}), run: async () => ({}) });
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
    const children = done.stages[0]?.children;
    expect(done.status).toBe('ok');
    expect(children?.[0]?.state).toBe('skipped');
    expect(children?.[1]?.state).toBe('done');
  });

  it('★★ stopWhen 提前结束：没走到的子节点全部 skipped，父阶段仍 done', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      stopWhen: { $exists: { $lit: true } },
      steps: [
        { id: 'a', title: 'A', action: 'a' },
        { id: 'b', title: 'B', action: 'b' },
      ],
    };
    const actions = actionsOf({ a: async () => ({}), b: async () => ({}) });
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
    const stage = done.stages[0];
    expect(done.status).toBe('ok');
    expect(stage?.state).toBe('done');
    expect(stage?.children.map((child) => child.state)).toEqual(['skipped', 'skipped']);
    expect(done.progress).toEqual({ done: 2, total: 2 });
  });

  it('★★ retry：流程第 2 次跑到同一个子节点，attempt 跟着加', async () => {
    let calls = 0;
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [
        {
          id: 'build',
          title: '构建',
          action: 'build',
          retry: { attempts: 1, delayMs: 0 },
        },
      ],
    };
    const actions = actionsOf({
      build: async () => {
        calls += 1;
        if (calls === 1) throw new Error('flaky');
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
    const child = done.stages[0]?.children[0];
    expect(done.status).toBe('ok');
    expect(child?.state).toBe('done');
    expect(child?.attempt).toBe(2);
    expect(calls).toBe(2);
  });

  it('★★ links 落在事件行，不再复制进子阶段 links', async () => {
    const link = { href: 'https://example.test/a', text: 'A' };
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [{ id: 'a', title: 'A', action: 'a' }],
    };
    const actions = actionsOf({
      a: async (_input, ctx) => {
        ctx.log('日志', [link]);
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
    const child = done.stages[0]?.children[0];
    const event = child?.events.find((one) => one.text === '日志');
    expect(event?.links).toEqual([link]);
    expect(child?.links).toEqual([]);
  });

  it('★★ 两条 flow 先建子组：组下两组 step，不撞路径', async () => {
    const flowA: FlowDefinition = {
      id: 'a',
      title: 'A',
      steps: [{ id: 'one', title: '一', action: 'one' }],
    };
    const flowB: FlowDefinition = {
      id: 'b',
      title: 'B',
      steps: [{ id: 'two', title: '二', action: 'two' }],
    };
    const actions = actionsOf({ one: async () => ({}), two: async () => ({}) });
    const { settle } = harness([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const group = ctx.child('flows', '两条');
          await flowInto(group, flowA, { actions, host: createFlowHost() });
          await flowInto(group, flowB, { actions, host: createFlowHost() });
          group.enter();
          group.done();
        },
      },
    ]);
    const done = await settle;
    const group = done.stages[0]?.children[0];
    expect(done.status).toBe('ok');
    expect(group?.id).toBe('release.flows');
    expect(group?.children.map((child) => child.id)).toEqual([
      'release.flows.one',
      'release.flows.two',
    ]);
    expect(group?.children.map((child) => child.state)).toEqual(['done', 'done']);
    expect(group?.state).toBe('done');
    expect(done.progress).toEqual({ done: 2, total: 2 });
  });

  it('★★ 流程 step id 含点：桥直接拒绝，父阶段 failed', async () => {
    const flow: FlowDefinition = {
      id: 'release',
      title: '发布',
      steps: [{ id: 'a.b', title: '坏', action: 'noop' }],
    };
    const actions = actionsOf({ noop: async () => ({}) });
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
    expect(done.status).toBe('failed');
    expect(done.stages[0]?.why).toContain('不能含 .');
  });
});
