import { describe, expect, it } from 'vitest';
import type { DshHostContext, DshToolDefinition, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { LongTaskSnapshot, LongTaskTreeChange } from '@dsh-workbench/shared/host-internal/longtask';
import type { LongTaskTreeRuns, UnitMountResult } from '@dsh-workbench/shared/host-internal/unit';
import { stopRouteOf } from '@dsh-workbench/shared/host-internal/longtask';
import { panelsFactsOf } from '../unit/handoff';
import type { LongTaskRunsLookup } from '../tools/tool-descriptor';
import { registerPanelsToolSurface, type PanelsToolSurfaceDeps } from '../tools/tool-surface';
import { LONG_TASKS_LIST_TOOL, LONG_TASKS_STOP_TOOL } from '../../unit';
import { stageOf } from '../../../../shared/api/host/__tests__/long-task-fixtures';
import { withRunsRoute } from '../../../../kernel/host/unit-runs';

const NOW = '2026-10-21T00:00:00.000Z';

type Mode = 'running' | 'stopping' | 'needs-human' | 'stopped' | 'ok' | 'failed';

function registryOf(options: {
  readonly id: string;
  readonly target: string;
  readonly mode: Mode;
  readonly step?: string | undefined;
  readonly session?: string | undefined;
  readonly workspace?: string | undefined;
  readonly stoppable?: boolean | undefined;
  readonly onStop?: ((change: LongTaskTreeChange) => void) | undefined;
}): LongTaskTreeRuns {
  const workspace = options.workspace ?? '/w/x';
  let status = options.mode;
  const stage = stageOf({
    id: 'step',
    title: options.step ?? (options.mode === 'needs-human' ? '等你确认发布会话' : ''),
    state:
      options.mode === 'needs-human'
        ? 'waiting'
        : options.mode === 'stopped'
          ? 'stopped'
          : options.mode === 'ok'
            ? 'done'
            : options.mode === 'failed'
              ? 'failed'
              : 'running',
    progress: { done: 0, total: 1 },
    ...(options.mode === 'needs-human'
      ? { intervention: { title: '去控制台点确认' } }
      : {}),
    ...(options.mode === 'failed' ? { why: '炸了' } : {}),
  });
  const snapshot = (): LongTaskSnapshot => ({
    id: options.id,
    key: 'release',
    workspace,
    target: options.target,
    status,
    progress: { done: 0, total: 1 },
    stages: [stage],
    startedAt: NOW,
    at: NOW,
    ...(options.session === undefined ? {} : { session: options.session }),
    seen: false,
  });
  const current = snapshot();
  return {
    recent: () => [current],
    current: (path) => (path === workspace ? [current] : []),
    snapshot: (id) => {
      if (id !== options.id) return null;
      const next = snapshot();
      return { ...next, status };
    },
    stop: (id, by) => {
      if (id !== options.id) return false;
      if (status === 'ok' || status === 'stopped' || status === 'failed') return false;
      status = 'stopping';
      options.onStop?.({ kind: 'stop', snapshot: { ...snapshot(), status }, ...(by === undefined ? {} : { by }) });
      return true;
    },
    seen: () => false,
    recheck: () => false,
    answer: () => false,
    stoppableOf: () => options.stoppable !== false,
  };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function seeded(entries: ReadonlyArray<readonly [string, LongTaskTreeRuns]>): LongTaskRunsLookup {
  const table = new Map(entries);
  return () => table;
}

function harness(
  runs: LongTaskRunsLookup | undefined,
  workspaceRegistry?: unknown,
): Map<string, DshToolDefinition> {
  const seen = new Map<string, DshToolDefinition>();
  const registry = {
    register: (definition: DshToolDefinition) => {
      seen.set(definition.name, definition);
      return () => {};
    },
  };
  const ctx = {
    get: (key: string) =>
      key === 'tools' ? registry : key === 'workspaceRegistry' ? workspaceRegistry : undefined,
    logger: { info: () => {}, warn: () => {} },
  } as unknown as DshHostContext;
  registerPanelsToolSurface(
    ctx,
    { ...(runs === undefined ? {} : { longTaskRuns: runs }) } as unknown as PanelsToolSurfaceDeps,
    ['longTask'],
  );
  return seen;
}

function execAt(workspace: string | null, session: string | null): DshToolRunContext {
  return {
    agent: {
      session: {
        ...(session === null ? {} : { id: session }),
        header: { ...(workspace === null ? {} : { cwd: workspace }) },
      },
    },
  } as unknown as DshToolRunContext;
}

async function run(
  name: string,
  runs: LongTaskRunsLookup | undefined,
  args: unknown,
  exec: DshToolRunContext,
  workspaceRegistry?: unknown,
): Promise<Record<string, unknown>> {
  const tool = harness(runs, workspaceRegistry).get(name);
  expect(tool, name).toBeDefined();
  const execute = tool?.execute as unknown as (
    raw: unknown,
    context: DshToolRunContext,
  ) => Promise<Record<string, unknown>>;
  return execute(args, exec);
}

describe('workbench_long_tasks_list：一个工作区现在有哪几趟，一眼看完', () => {
  it('★ 行形状逐字：序号 · 单元 · 目标 · 口径词 · 当前一步 · id= · 来源', async () => {
    const runs = seeded([
      [
        'inventory',
        registryOf({
          id: 'run-1',
          target: 'env-prod',
          mode: 'running',
          step: '正在等新镜像部署到集群',
          session: 's1',
        }),
      ],
    ]);
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x', 's1'));

    expect(result['text']).toBe(
      '当前工作区：/w/x\n1. inventory · env-prod · 运行中 · 正在等新镜像部署到集群 · id=run-1 · 本会话发起',
    );
  });

  it('★ 按会话工作目录解析出的有效根列出与核对长任务（不拿原始 cwd 字符串硬比）', async () => {
    const record = {
      id: 'w1',
      defaultEnvironmentId: 'env-1',
      title: '多目录',
      sessionIds: ['s1'],
    };
    const environment = {
      id: 'env-1',
      resources: [
        { kind: 'dir', path: '/w/main' },
        { kind: 'dir', path: '/w/x' },
      ],
      createdAt: '',
      updatedAt: '',
    };
    const workspaceRegistry = {
      list: () => [record],
      resolveBySession: (sessionId: string) => (sessionId === 's1' ? record : undefined),
      resolveByPath: async () => {
        throw new Error('not main');
      },
      environments: {
        mainDirectory: () => '/w/main',
        get: (id: string) => (id === 'env-1' ? environment : undefined),
        require: () => environment,
      },
    };
    const runs = seeded([
      [
        'inventory',
        registryOf({ id: 'run-1', target: 'env-prod', mode: 'running', workspace: '/w/x', session: 's1' }),
      ],
    ]);

    const listing = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x/deep', 's1'), workspaceRegistry);
    expect(String(listing['text'])).toContain('当前工作区：/w/x');
    expect(String(listing['text'])).toContain('id=run-1');

    const stopping = await run(
      LONG_TASKS_STOP_TOOL,
      runs,
      { unit: 'inventory', id: 'run-1' },
      execAt('/w/x/deep', 's1'),
      workspaceRegistry,
    );
    expect(stopping['stopped']).toBe(true);
  });

  it('★ 行记原始 cwd、板按有效根：包含关系仍列出并可停止', async () => {
    const record = {
      id: 'w1',
      defaultEnvironmentId: 'env-1',
      title: '多目录',
      sessionIds: ['s1'],
    };
    const environment = {
      id: 'env-1',
      resources: [{ kind: 'dir', path: '/w/x' }],
      createdAt: '',
      updatedAt: '',
    };
    const workspaceRegistry = {
      list: () => [record],
      resolveBySession: (sessionId: string) => (sessionId === 's1' ? record : undefined),
      resolveByPath: async () => {
        throw new Error('not main');
      },
      environments: {
        mainDirectory: () => '/w/x',
        get: (id: string) => (id === 'env-1' ? environment : undefined),
        require: () => environment,
      },
    };
    const runs = seeded([
      [
        'inventory',
        registryOf({ id: 'run-1', target: 'env-prod', mode: 'running', workspace: '/w/x/deep', session: 's1' }),
      ],
    ]);

    const listing = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x/deep', 's1'), workspaceRegistry);
    expect(String(listing['text'])).toContain('当前工作区：/w/x');
    expect(String(listing['text'])).toContain('id=run-1');

    const stopping = await run(
      LONG_TASKS_STOP_TOOL,
      runs,
      { unit: 'inventory', id: 'run-1' },
      execAt('/w/x/deep', 's1'),
      workspaceRegistry,
    );
    expect(stopping['stopped']).toBe(true);
  });

  it('★ 六种口径词一一对应六种态（running / stopping / needs-human / stopped / ok / failed）', async () => {
    const runs = seeded([
      ['a', registryOf({ id: 'run-1', target: 'one', mode: 'running' })],
      ['b', registryOf({ id: 'run-2', target: 'two', mode: 'stopping' })],
      ['c', registryOf({ id: 'run-3', target: 'three', mode: 'needs-human' })],
      ['e', registryOf({ id: 'run-5', target: 'five', mode: 'stopped' })],
      ['f', registryOf({ id: 'run-6', target: 'six', mode: 'ok' })],
      ['g', registryOf({ id: 'run-7', target: 'seven', mode: 'failed' })],
    ]);
    await tick();
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x', 's1'));
    const text = String(result['text']);

    expect(text).toContain('运行中');
    expect(text).toContain('停止中');
    expect(text).toContain('待处理');
    expect(text).toContain('已停止');
    expect(text).toContain('已完成');
    expect(text).toContain('失败');
  });

  it('★★ 等人处理那行补「要人做：<intervention.title>」，步骤那句照旧', async () => {
    const runs = seeded([
      ['inventory', registryOf({ id: 'run-1', target: 'env-prod', mode: 'needs-human', session: 's1' })],
    ]);
    await tick();
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x', 's1'));

    expect(result['text']).toBe(
      '当前工作区：/w/x\n' +
        '1. inventory · env-prod · 待处理 · 等你确认发布会话 · 待用户处理：去控制台点确认 · id=run-1 · 本会话发起',
    );
  });

  it('★ 没人等人的行不补那句（intervention 只属于等人节点）', async () => {
    const runs = seeded([
      ['a', registryOf({ id: 'run-1', target: 'one', mode: 'running', session: 's1' })],
    ]);
    await tick();
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x', 's1'));
    const text = String(result['text']);

    expect(text).not.toContain('要人做');
  });

  it('★ 列表工具描述提到「待处理」（agent 读到就知道行里会写明要用户做什么）', () => {
    const seen = harness(undefined);
    const description = String(seen.get(LONG_TASKS_LIST_TOOL)?.description);

    expect(description).toContain('待处理');
  });

  it('★ 三种来源词：我起的（session === 调用方会话）/ 用户按的（没记来源）/ 别的会话起的', async () => {
    const runs = seeded([
      ['mine', registryOf({ id: 'run-1', target: 'one', mode: 'running', session: 's1' })],
      ['user', registryOf({ id: 'run-2', target: 'two', mode: 'running' })],
      ['other', registryOf({ id: 'run-3', target: 'three', mode: 'running', session: 's9' })],
    ]);
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x', 's1'));
    const text = String(result['text']);

    expect(text).toContain('本会话发起');
    expect(text).toContain('用户发起');
    expect(text).toContain('其他会话发起');
  });

  it('★ 空态：这个工作区一趟都没有（也没有十分钟内刚收尾的）', async () => {
    const result = await run(LONG_TASKS_LIST_TOOL, seeded([]), {}, execAt('/w/x', 's1'));

    expect(result['text']).toBe('当前工作区没有运行中的长任务，也没有十分钟内刚结束的。要起一趟长任务，调对应模块的工具。');
    expect(result['runs']).toEqual([]);
  });

  it('★ 没有注册表（老外壳）也回那句空态，不炸', async () => {
    const result = await run(LONG_TASKS_LIST_TOOL, undefined, {}, execAt('/w/x', 's1'));

    expect(result['text']).toBe('当前工作区没有运行中的长任务，也没有十分钟内刚结束的。要起一趟长任务，调对应模块的工具。');
  });

  it('★ 不知道工作区：这条读不了（长任务按工作区记）', async () => {
    const runs = seeded([['inventory', registryOf({ id: 'run-1', target: 'env-prod', mode: 'running' })]]);
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt(null, 's1'));

    expect(result['text']).toBe('读不到当前会话所在的工作区。长任务按工作区记录，无法读取。');
    expect(result['runs']).toEqual([]);
  });

  it('★ 只挑这个工作区的：别的目录那几趟不上屏', async () => {
    const runs = seeded([
      ['mine', registryOf({ id: 'run-1', target: 'one', mode: 'running', workspace: '/w/x' })],
      ['elsewhere', registryOf({ id: 'run-2', target: 'two', mode: 'running', workspace: '/w/y' })],
    ]);
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x', 's1'));

    expect(result['text']).toContain('one');
    expect(result['text']).not.toContain('two');
  });

  it('★ 交出去的结果带 unit（事实认领从它长出来）：每条一行、单元去重', async () => {
    const runs = seeded([
      ['inventory', registryOf({ id: 'run-1', target: 'env-prod', mode: 'running' })],
      ['demo', registryOf({ id: 'run-2', target: 'board', mode: 'running' })],
    ]);
    const result = await run(LONG_TASKS_LIST_TOOL, runs, {}, execAt('/w/x', 's1'));

    const claimed = panelsFactsOf({ source: LONG_TASKS_LIST_TOOL, args: {}, result }, []);
    const wrapped = panelsFactsOf({ source: LONG_TASKS_LIST_TOOL, args: {}, result: { value: result } }, []);
    expect(claimed).toEqual(['inventory/runs', 'demo/runs']);
    expect(wrapped).toEqual(['inventory/runs', 'demo/runs']);
  });

  it('★ 没列到单元就不认领事实（空态不惊动谁）', () => {
    expect(panelsFactsOf({ source: LONG_TASKS_LIST_TOOL, args: {}, result: { runs: [] } }, [])).toEqual([]);
    expect(panelsFactsOf({ source: LONG_TASKS_LIST_TOOL, args: {}, result: {} }, [])).toEqual([]);
  });

  it('★ 没有 tools 服务：一把都不注册（不炸）', () => {
    const ctx = { get: () => undefined, logger: { info: () => {}, warn: () => {} } } as unknown as DshHostContext;

    expect(
      registerPanelsToolSurface(ctx, {} as unknown as PanelsToolSurfaceDeps, ['longTask']),
    ).toEqual([]);
  });
});

describe('workbench_long_tasks_stop：四面围栏与四类回执', () => {
  const inventory = (mode: Mode, workspace = '/w/x', session?: string): LongTaskRunsLookup =>
    seeded([['inventory', registryOf({ id: 'run-1', target: 'env-prod', mode, workspace, session })]]);

  it('★★ 认识且活着：请求停止 → stopping + 那句回执逐字', async () => {
    const runs = inventory('running');
    const result = await run(LONG_TASKS_STOP_TOOL, runs, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));

    expect(result['text']).toBe(
      '已请求停止：inventory · env-prod（run-1）。模块完成之后才会变成已停止。',
    );
    expect(result['stopped']).toBe(true);
    expect(runs().get('inventory')?.snapshot('run-1')?.status).toBe('stopping');
  });

  it('★ 停自己起的那一趟：`by` 交给注册表（回流靠它认"是不是自己按的"）', async () => {
    const changes: LongTaskTreeChange[] = [];
    const runs = seeded([
      ['inventory', registryOf({ id: 'run-1', target: 'env-prod', mode: 'running', session: 's1', onStop: (change) => changes.push(change) })],
    ]);
    await run(LONG_TASKS_STOP_TOOL, runs, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));

    expect(changes.at(-1)?.kind).toBe('stop');
    expect(changes.at(-1)?.by).toBe('s1');
    expect(changes.at(-1)?.snapshot.session).toBe('s1');
  });

  it('★ 认识但已收尾：回"已经不在跑了（口径）"，一个字都不动', async () => {
    const finished = inventory('ok');
    await tick();
    const done = await run(LONG_TASKS_STOP_TOOL, finished, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));
    const stoppedRuns = inventory('stopped');
    await tick();
    const stopped = await run(LONG_TASKS_STOP_TOOL, stoppedRuns, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));

    expect(done['text']).toBe('这条长任务已不在运行（已完成），未重复执行。');
    expect(stopped['text']).toBe('这条长任务已不在运行（已停止），未重复执行。');
    expect(done['stopped']).toBe(false);
    expect(finished().get('inventory')?.snapshot('run-1')?.status).toBe('ok');
  });

  it('★★ 模块没声明 stoppable：拒，状态与信号都不动', async () => {
    const runs = seeded([
      ['inventory', registryOf({ id: 'run-1', target: 'env-prod', mode: 'running', stoppable: false })],
    ]);
    const result = await run(LONG_TASKS_STOP_TOOL, runs, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));

    expect(result['text']).toBe('这条长任务无法停止：模块没有接中断信号，只能等它运行结束。');
    expect(result['stopped']).toBe(false);
    expect(runs().get('inventory')?.snapshot('run-1')?.status).toBe('running');
  });

  it('★ 已经在停：回"已经在停"，不重复发', async () => {
    const runs = inventory('stopping');
    const result = await run(LONG_TASKS_STOP_TOOL, runs, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));

    expect(result['text']).toBe('这条长任务正在停止（inventory · env-prod）；完成后状态变为已停止，无需重复调用。');
    expect(result['stopped']).toBe(false);
    expect(runs().get('inventory')?.snapshot('run-1')?.status).toBe('stopping');
  });

  it('★ 不认识的 id / 没这一格：回"没有这一趟 —— unit/id 对不上"并指到 list', async () => {
    const runs = inventory('running');

    for (const args of [
      { unit: 'inventory', id: 'run-9' },
      { unit: 'demo', id: 'run-1' },
    ]) {
      const result = await run(LONG_TASKS_STOP_TOOL, runs, args, execAt('/w/x', 's1'));
      expect(result['text'], JSON.stringify(args)).toBe('没有这条长任务：unit 与 id 不匹配；先用 workbench_long_tasks_list 核对。');
      expect(result['stopped'], JSON.stringify(args)).toBe(false);
    }
    expect(runs().get('inventory')?.snapshot('run-1')?.status).toBe('running');
  });

  it('★ 缺 unit / id：说清要补什么，不把缺参当"查无此任务"', async () => {
    const runs = inventory('running');

    for (const args of [{ unit: 'inventory' }, { id: 'run-1' }, {}]) {
      const result = await run(LONG_TASKS_STOP_TOOL, runs, args, execAt('/w/x', 's1'));
      expect(result['text'], JSON.stringify(args)).toBe('需要 unit 与 id（都从 workbench_long_tasks_list 取）。');
      expect(result['stopped'], JSON.stringify(args)).toBe(false);
    }
    expect(runs().get('inventory')?.snapshot('run-1')?.status).toBe('running');
  });

  it('★ 工作区围栏：不在你当前工作区的那一趟，当场拒、一个字都不动', async () => {
    const runs = inventory('running', '/w/y');
    const result = await run(LONG_TASKS_STOP_TOOL, runs, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));

    expect(result['text']).toBe('这条长任务不在当前工作区（位于 /w/y），未执行停止。');
    expect(result['stopped']).toBe(false);
    expect(runs().get('inventory')?.snapshot('run-1')?.status).toBe('running');
  });

  it('★ 不知道会话在哪个工作区：按原句明确拒绝', async () => {
    const runs = inventory('running');
    const result = await run(LONG_TASKS_STOP_TOOL, runs, { unit: 'inventory', id: 'run-1' }, execAt(null, 's1'));

    expect(result['text']).toBe('这条长任务不在当前工作区（位于 /w/x），未执行停止。');
    expect(runs().get('inventory')?.snapshot('run-1')?.status).toBe('running');
  });

  it('★★ 路由与工具对围栏 / stoppable / 无工作区给同一套拒绝', async () => {
    const mounted = (): UnitMountResult => ({
      routes: {},
      registerTools: () => [],
    });
    const routeHandle = (facade: LongTaskTreeRuns): ((payload: unknown) => unknown) => {
      const mountedResult = withRunsRoute(mounted(), 'inventory', facade);
      const action = (mountedResult.actions ?? []).find(
        (item) => item.resource === stopRouteOf('inventory'),
      );
      if (action === undefined) throw new Error('没有 stop 动作');
      return action.handle;
    };
    const outside = registryOf({
      id: 'run-1',
      target: 'env-prod',
      mode: 'running',
      workspace: '/w/y',
    });
    const unstoppable = registryOf({
      id: 'run-1',
      target: 'env-prod',
      mode: 'running',
      workspace: '/w/x',
      stoppable: false,
    });
    const live = registryOf({ id: 'run-1', target: 'env-prod', mode: 'running', workspace: '/w/x' });
    const outsideText = '这条长任务不在当前工作区（位于 /w/y），未执行停止。';
    const unstoppableText = '这条长任务无法停止：模块没有接中断信号，只能等它运行结束。';
    const noWorkspaceText = '这条长任务不在当前工作区（位于 /w/x），未执行停止。';

    expect(routeHandle(outside)({ id: 'run-1', workspace: '/w/x' })).toEqual({
      ok: false,
      text: outsideText,
    });
    expect(
      (await run(
        LONG_TASKS_STOP_TOOL,
        seeded([['inventory', outside]]),
        { unit: 'inventory', id: 'run-1' },
        execAt('/w/x', 's1'),
      ))['text'],
    ).toBe(outsideText);
    expect(routeHandle(unstoppable)({ id: 'run-1', workspace: '/w/x' })).toEqual({
      ok: false,
      text: unstoppableText,
    });
    expect(
      (await run(
        LONG_TASKS_STOP_TOOL,
        seeded([['inventory', unstoppable]]),
        { unit: 'inventory', id: 'run-1' },
        execAt('/w/x', 's1'),
      ))['text'],
    ).toBe(unstoppableText);
    expect(routeHandle(live)({ id: 'run-1' })).toEqual({ ok: false, text: noWorkspaceText });
    expect(
      (await run(
        LONG_TASKS_STOP_TOOL,
        seeded([['inventory', live]]),
        { unit: 'inventory', id: 'run-1' },
        execAt(null, 's1'),
      ))['text'],
    ).toBe(noWorkspaceText);
    expect(outside.snapshot('run-1')?.status).toBe('running');
    expect(unstoppable.snapshot('run-1')?.status).toBe('running');
    expect(live.snapshot('run-1')?.status).toBe('running');
  });

  it('★ 没有注册表 → 没有这一趟', async () => {
    const none = await run(LONG_TASKS_STOP_TOOL, undefined, { unit: 'inventory', id: 'run-1' }, execAt('/w/x', 's1'));

    expect(none['text']).toBe('没有这条长任务：unit 与 id 不匹配；先用 workbench_long_tasks_list 核对。');
  });

  it('★ 两把工具都进注册表（`writes` 分类只有清单那处真相：stop 在 `WRITE_TOOLS` 里，扫全表那套判据在 approval.test.ts）', () => {
    const seen = harness(undefined);
    expect([...seen.keys()].sort()).toEqual([LONG_TASKS_LIST_TOOL, LONG_TASKS_STOP_TOOL].sort());
  });

  it('★ 输出那一格：render 交回原文那句话（不是整包 JSON）', () => {
    const seen = harness(undefined);
    const list = seen.get(LONG_TASKS_LIST_TOOL)?.output;
    const stop = seen.get(LONG_TASKS_STOP_TOOL)?.output;

    expect(list?.render(undefined, { text: '一句话', runs: [] })).toEqual([{ type: 'text', text: '一句话' }]);
    expect(stop?.render(undefined, { text: '停了', stopped: true })).toEqual([{ type: 'text', text: '停了' }]);
    expect(String((list?.render(undefined, { runs: [] })[0] as { text?: unknown } | undefined)?.text)).toContain('"runs"');
    expect(String((stop?.render(undefined, null)[0] as { text?: unknown } | undefined)?.text)).toBe('null');
  });
});
