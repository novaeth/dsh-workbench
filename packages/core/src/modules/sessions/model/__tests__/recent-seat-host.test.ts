import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { RECENT_SEATS_ROUTE } from '@dsh-workbench/shared/contract/protocol/recent-seats';
import { mountRecentSeats } from '../recent-seat-host';

interface FakeWorkspace {
  readonly id: string;
  readonly title: string;
  readonly path?: string;
  readonly sessionIds: string[];
}

interface FakeSession {
  readonly sessionId: string;
  readonly updatedAt: number;
  readonly blank: boolean;
  readonly origin?: string;
  readonly parentSessionId?: string;
  readonly running: boolean;
}

interface WorldOptions {
  readonly baseline?: readonly FakeSession[];
  readonly workspaces?: readonly FakeWorkspace[];
  readonly archived?: readonly string[];
  readonly pending?: readonly { readonly event: string; readonly agentId: string }[];
  readonly omit?: readonly string[];
  readonly listError?: Error;
  readonly followError?: Error;
}

function makeWorld(options: WorldOptions = {}) {
  const baseline = [...(options.baseline ?? [])];
  const workspaces = (options.workspaces ?? []).map((workspace) => ({
    id: workspace.id,
    title: workspace.title,
    path: workspace.path ?? `/w/${workspace.id}`,
    defaultEnvironmentId: `env-${workspace.id}`,
    sessionIds: [...workspace.sessionIds],
  }));
  const archived = [...(options.archived ?? [])];
  let pending = [...(options.pending ?? [])];
  const omitted = new Set(options.omit ?? []);
  const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
  const cleanups: (() => void)[] = [];
  const warnings: string[] = [];
  const bumps: string[][] = [];
  const frames: unknown[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  const pushRead = (frame: unknown): void => {
    frames.push(frame);
    wake?.();
    wake = null;
  };
  const closeRead = (): void => {
    closed = true;
    wake?.();
    wake = null;
  };
  async function* readFrames(signal: AbortSignal): AsyncIterable<unknown> {
    signal.addEventListener('abort', closeRead);
    while (!closed || frames.length > 0) {
      if (frames.length === 0) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        continue;
      }
      yield frames.shift();
    }
  }
  const services: Record<string, unknown> = {
    workspaceRegistry: {
      list: () => workspaces.map((workspace) => ({
        id: workspace.id,
        title: workspace.title,
        defaultEnvironmentId: workspace.defaultEnvironmentId,
        sessionIds: [...workspace.sessionIds],
      })),
      environments: {
        mainDirectory: (environmentId: string) =>
          workspaces.find((workspace) => workspace.defaultEnvironmentId === environmentId)?.path ?? '',
      },
      archivedSessionIds: archived,
    },
    sessionController: {
      list: async () => {
        if (options.listError !== undefined) throw options.listError;
        return { items: [...baseline] };
      },
    },
    typertGateway: {
      getPendingRemoteEvents: () => pending,
    },
    sessionStatus: {
      follow: (signal: AbortSignal) => {
        if (options.followError !== undefined) throw options.followError;
        return readFrames(signal);
      },
    },
  };
  for (const name of omitted) delete services[name];
  const effect = (fn: () => void | (() => void)): void => {
    const cleanup = fn();
    if (typeof cleanup === 'function') cleanups.push(cleanup);
  };
  const ctx = {
    get: (name: string) => services[name],
    on: (name: string, handler: (...args: unknown[]) => void) => {
      let set = handlers.get(name);
      if (set === undefined) {
        set = new Set();
        handlers.set(name, set);
      }
      set.add(handler);
      return () => {
        set?.delete(handler);
      };
    },
    effect,
    inject: (names: readonly string[], callback: (scoped: { get: (name: string) => unknown; effect: typeof effect }) => void) => {
      if (names.some((name) => services[name] === undefined)) return;
      callback({ get: (name: string) => services[name], effect });
    },
    logger: { warn: (message: string) => { warnings.push(message); } },
  } as unknown as DshHostContext;
  const routes: RouteTable = {};
  const mount = (): void => {
    mountRecentSeats({ ctx, routes, bump: (names) => { bumps.push([...names]); } });
  };
  const emit = (name: string, ...args: unknown[]): void => {
    for (const handler of handlers.get(name) ?? []) handler(...args);
  };
  const snapshot = (): {
    readonly ok: boolean;
    readonly epoch: string;
    readonly order: readonly string[];
    readonly rows: Readonly<Record<string, { readonly workspaceId: string | null; readonly workspace: string }>>;
  } => {
    const handler = routes[RECENT_SEATS_ROUTE];
    if (handler === undefined) throw new Error('missing recent seats route');
    return handler(new URLSearchParams()) as {
      readonly ok: boolean;
      readonly epoch: string;
      readonly order: readonly string[];
      readonly rows: Readonly<Record<string, { readonly workspaceId: string | null; readonly workspace: string }>>;
    };
  };
  const dispose = (): void => {
    for (const cleanup of cleanups.reverse()) cleanup();
    cleanups.length = 0;
  };
  return {
    mount,
    emit,
    snapshot,
    pushRead,
    dispose,
    warnings,
    bumps,
    baseline,
    workspaces,
    archived,
    setPending: (next: readonly { readonly event: string; readonly agentId: string }[]) => {
      pending = [...next];
    },
    renameWorkspace: (id: string, title: string): void => {
      const one = workspaces.find((workspace) => workspace.id === id);
      if (one !== undefined) one.title = title;
    },
    order: (): readonly string[] => snapshot().order,
  };
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(1);
}

function session(id: string, updatedAt: number, patch: Partial<FakeSession> = {}): FakeSession {
  return { sessionId: id, updatedAt, blank: false, running: false, ...patch };
}

function workspace(id: string, sessionIds: readonly string[]): FakeWorkspace {
  return { id, title: id, sessionIds: [...sessionIds] };
}

let world: ReturnType<typeof makeWorld> | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  world?.dispose();
  world = null;
  vi.useRealTimers();
});

describe('宿主内存的最近分组抢位', () => {
  it('★ 挂载即注册只读快照：空顺序、空 rows、固定 epoch', async () => {
    world = makeWorld({ omit: ['workspaceRegistry', 'sessionController', 'typertGateway', 'sessionStatus'] });
    world.mount();
    await settle();
    const snapshot = world.snapshot();
    expect(snapshot).toMatchObject({ ok: true, order: [], rows: {} });
    expect(snapshot.epoch.length).toBeGreaterThan(0);
    world.emit('agent/resumed', {});
    await settle();
    expect(world.snapshot().epoch).toBe(snapshot.epoch);
  });

  it('★ 启动时按宿主会话基线的 updatedAt 铺底；只有顺序变化才记事实', async () => {
    world = makeWorld({
      baseline: [session('a', 1), session('b', 3), session('c', 2)],
      workspaces: [workspace('w1', ['a', 'b', 'c'])],
    });
    world.mount();
    await settle();
    expect(world.snapshot()).toMatchObject({ ok: true, order: ['b', 'c', 'a'] });
    const epoch = world.snapshot().epoch;
    expect(epoch.length).toBeGreaterThan(0);
    expect(world.bumps).toEqual([[RECENT_SEATS_ROUTE]]);
    expect(world.snapshot().epoch).toBe(epoch);
    world.emit('agent/resumed');
    await settle();
    expect(world.bumps).toHaveLength(1);
  });

  it('★ 未挂工作区的会话也进入最近分组的顺序', async () => {
    world = makeWorld({
      baseline: [session('a', 1), session('loose', 5)],
      workspaces: [workspace('w1', ['a'])],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['loose', 'a']);
    expect(world.snapshot().rows).toEqual({
      loose: { workspaceId: null, workspace: '' },
      a: { workspaceId: 'w1', workspace: 'w1' },
    });
  });

  it('★ 准入与行归属：跨工作区去重，跳过归档 / 子代理 / 未 engaged 空白；engaged 空白算候选', async () => {
    world = makeWorld({
      baseline: [
        session('a', 10),
        session('b', 5, { blank: true }),
        session('child', 7, { origin: 'subagent' }),
        session('loose', 4),
        session('engaged-blank', 1, { blank: true }),
      ],
      workspaces: [workspace('w1', ['archived', 'child', 'b', 'a', 'ghost']), workspace('w2', ['a'])],
      archived: ['archived'],
      pending: [{ event: 'approval/request', agentId: 'ghost' }],
    });
    world.mount();
    world.emit('api-session/status', 'engaged-blank', true);
    await settle();
    expect(world.order()).toEqual(['engaged-blank', 'a', 'loose']);
    expect(world.snapshot().rows).toEqual({
      'engaged-blank': { workspaceId: null, workspace: '' },
      a: { workspaceId: 'w1', workspace: 'w1' },
      loose: { workspaceId: null, workspace: '' },
    });
    world.emit('api-session/status', 'engaged-blank', false);
    await settle();
    expect(world.order()).toEqual(['engaged-blank', 'a', 'loose']);
  });

  it('★ 活动位：待处理 > 未读 > 运行中；子代理运行算父会话运行', async () => {
    world = makeWorld({
      baseline: [
        session('idle', 4),
        session('pending', 3),
        session('unread', 2),
        session('parent', 1),
        session('child', 6, { origin: 'subagent', parentSessionId: 'parent', running: true }),
      ],
      workspaces: [workspace('w1', ['idle', 'pending', 'unread', 'parent', 'child'])],
      pending: [{ event: 'approval/request', agentId: 'pending' }],
    });
    world.pushRead({
      type: 'baseline',
      items: [{ sessionId: 'unread', completedTurn: 1, readTurn: 0, manualUnread: false, failed: false }],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['pending', 'unread', 'parent', 'idle']);
  });

  it('★ 运行中取事件覆盖值：基线说在跑但状态事件说停了就不算活动', async () => {
    world = makeWorld({
      baseline: [session('a', 1, { running: true }), session('b', 4)],
      workspaces: [workspace('w1', ['a', 'b'])],
    });
    world.mount();
    world.emit('api-session/status', 'a', false);
    await settle();
    expect(world.order()).toEqual(['b', 'a']);
  });

  it('★ 只改行归属元数据也发布新快照：顺序不变但事实记一笔', async () => {
    world = makeWorld({
      baseline: [session('a', 2), session('b', 1)],
      workspaces: [workspace('w1', ['a', 'b'])],
    });
    world.mount();
    await settle();
    expect(world.snapshot().rows.a).toEqual({ workspaceId: 'w1', workspace: 'w1' });
    expect(world.bumps).toHaveLength(1);
    world.renameWorkspace('w1', '新名字');
    world.emit('domain/changed', { domain: 'workspace', table: '', key: '', operation: 'put', value: {} });
    await settle();
    expect(world.order()).toEqual(['a', 'b']);
    expect(world.snapshot().rows.a).toEqual({ workspaceId: 'w1', workspace: '新名字' });
    expect(world.bumps).toHaveLength(2);
  });

  it('★ 工作区标题为空时，宿主快照行标签回退到目录', async () => {
    world = makeWorld({
      baseline: [session('a', 1)],
      workspaces: [{ id: 'w1', title: '', path: '/w/alpha', sessionIds: ['a'] }],
    });
    world.mount();
    await settle();
    expect(world.snapshot().rows).toEqual({
      a: { workspaceId: 'w1', workspace: '/w/alpha' },
    });
  });

  it('★ 宿主启动时把当前的运行中、待处理、未读抢到最前', async () => {
    world = makeWorld({
      baseline: [session('a', 1), session('b', 3), session('c', 2)],
      workspaces: [workspace('w1', ['a', 'b', 'c'])],
      pending: [{ event: 'approval/request', agentId: 'a' }],
    });
    world.pushRead({
      type: 'baseline',
      items: [{ sessionId: 'c', completedTurn: 1, readTurn: 0, manualUnread: false, failed: false }],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['a', 'c', 'b']);
  });

  it('★ 运行中出现抢位，运行结束不降位；子代理运行算父会话运行', async () => {
    world = makeWorld({
      baseline: [
        session('p', 1),
        session('o', 3),
        session('x', 2, { origin: 'subagent', parentSessionId: 'p' }),
      ],
      workspaces: [workspace('w1', ['p', 'o', 'x'])],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['o', 'p']);
    world.emit('api-session/status', 'x', true);
    await settle();
    expect(world.order()).toEqual(['p', 'o']);
    world.emit('api-session/status', 'x', false);
    await settle();
    expect(world.order()).toEqual(['p', 'o']);
    world.emit('api-session/removed', 'p');
    await settle();
    expect(world.order()).toEqual(['o']);
    world.emit('api-session/removed', 'x');
    await settle();
    expect(world.order()).toEqual(['o']);
  });

  it('★ 会话新增、消息活动与工作区归档都会让宿主重算成员', async () => {
    world = makeWorld({
      baseline: [session('a', 5, { blank: true }), session('b', 4)],
      workspaces: [workspace('w1', ['a', 'b'])],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['b']);
    world.emit('api-session/activity', 'a', 10);
    await settle();
    expect(world.order()).toEqual(['b', 'a']);
    world.emit('api-session/status', 'a', true);
    await settle();
    world.emit('api-session/status', 'a', false);
    await settle();
    expect(world.order()).toEqual(['a', 'b']);
    world.workspaces[0]?.sessionIds.push('n');
    world.emit('api-session/added', {
      sessionId: 'n',
      updatedAt: 99,
      blank: true,
      running: true,
    });
    world.emit('domain/changed', { domain: 'workspace', table: '', key: '', operation: 'put', value: {} });
    await settle();
    expect(world.order()).toEqual(['n', 'a', 'b']);
    world.archived.push('b');
    world.emit('domain/changed', { domain: 'workspace', table: '', key: '', operation: 'put', value: {} });
    await settle();
    expect(world.order()).toEqual(['n', 'a']);
    world.emit('domain/changed', { domain: 'other', table: '', key: '', operation: 'deleted' });
    await settle();
    expect(world.order()).toEqual(['n', 'a']);
  });

  it('★ 待处理：agent/paused 后刷新 gateway；resumed 结束但不降位；不认其它事件', async () => {
    world = makeWorld({
      baseline: [session('a', 3), session('b', 2), session('c', 1)],
      workspaces: [workspace('w1', ['a', 'b', 'c'])],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['a', 'b', 'c']);
    world.setPending([{ event: 'user-questions/request', agentId: 'c' }]);
    world.emit('agent/paused', { agent: { id: 'c' }, id: 'p1' });
    await vi.advanceTimersByTimeAsync(24);
    expect(world.order()).toEqual(['a', 'b', 'c']);
    await vi.advanceTimersByTimeAsync(30);
    await settle();
    expect(world.order()).toEqual(['c', 'a', 'b']);
    world.setPending([]);
    world.emit('agent/resumed', { agent: { id: 'c' }, id: 'p1' });
    await settle();
    expect(world.order()).toEqual(['c', 'a', 'b']);
    world.setPending([{ event: 'other/request', agentId: 'b' }]);
    world.emit('agent/resumed', { agent: { id: 'b' }, id: 'p2' });
    await settle();
    expect(world.order()).toEqual(['c', 'a', 'b']);
    world.setPending([{ event: 'approval/request', agentId: 'b' }]);
    world.emit('agent/paused', { agent: { id: 'b' }, id: 'p3' });
    world.emit('agent/paused', { agent: { id: 'b' }, id: 'p4' });
    await vi.advanceTimersByTimeAsync(30);
    await settle();
    expect(world.order()).toEqual(['b', 'c', 'a']);
  });

  it('★ 未读：reading records 的 baseline/changed 立即抢位，读完不降位，手工未读也抢位', async () => {
    world = makeWorld({
      baseline: [session('a', 3), session('b', 2), session('c', 1)],
      workspaces: [workspace('w1', ['a', 'b', 'c'])],
    });
    world.pushRead({
      type: 'baseline',
      items: [{ sessionId: 'c', completedTurn: 1, readTurn: 0, manualUnread: false, failed: false }],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['c', 'a', 'b']);
    world.pushRead({
      type: 'changed',
      state: { sessionId: 'b', completedTurn: 1, readTurn: 0, manualUnread: false, failed: false },
    });
    await settle();
    expect(world.order()).toEqual(['b', 'c', 'a']);
    world.pushRead({
      type: 'changed',
      state: { sessionId: 'b', completedTurn: 1, readTurn: 1, manualUnread: false, failed: false },
    });
    await settle();
    expect(world.order()).toEqual(['b', 'c', 'a']);
    world.pushRead({
      type: 'changed',
      state: { sessionId: 'c', completedTurn: 1, readTurn: 1, manualUnread: false, failed: false },
    });
    await settle();
    expect(world.order()).toEqual(['b', 'c', 'a']);
    world.pushRead({
      type: 'changed',
      state: { sessionId: 'a', completedTurn: 1, readTurn: 1, manualUnread: true, failed: false },
    });
    await settle();
    expect(world.order()).toEqual(['a', 'b', 'c']);
  });

  it('★ 宿主重启：新实例先按 updatedAt 铺底，再按当时活动位抢位；旧实例卸载后不再响应事件', async () => {
    const first = makeWorld({
      baseline: [session('a', 3), session('b', 2), session('c', 1)],
      workspaces: [workspace('w1', ['a', 'b', 'c'])],
    });
    first.mount();
    await settle();
    expect(first.order()).toEqual(['a', 'b', 'c']);
    const firstEpoch = first.snapshot().epoch;
    first.dispose();
    first.emit('api-session/status', 'c', true);
    await settle();
    expect(first.order()).toEqual(['a', 'b', 'c']);

    world = makeWorld({
      baseline: [session('a', 3), session('b', 2), session('c', 1, { running: true })],
      workspaces: [workspace('w1', ['a', 'b', 'c'])],
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual(['c', 'a', 'b']);
    expect(world.snapshot().epoch).not.toBe(firstEpoch);
  });

  it('★ 基线到达前收到的新增摘要不被旧基线覆盖；会话移除清成员', async () => {
    world = makeWorld({
      baseline: [session('a', 1, { blank: true }), session('b', 2)],
      workspaces: [workspace('w1', ['a', 'b'])],
    });
    world.mount();
    world.emit('api-session/added', {
      sessionId: 'a',
      updatedAt: 5,
      blank: false,
      origin: 'side',
      parentSessionId: 'p',
      running: false,
    });
    await settle();
    expect(world.order()).toEqual(['a', 'b']);
    world.emit('api-session/removed', 'a');
    await settle();
    expect(world.order()).toEqual(['b']);
  });

  it('★ 基线读取失败与跟读未读中断只记警告、不抛；服务都缺席时顺序为空', async () => {
    world = makeWorld({
      baseline: [session('a', 1)],
      workspaces: [workspace('w1', ['a'])],
      listError: new Error('list down'),
    });
    world.mount();
    await settle();
    expect(world.order()).toEqual([]);
    expect(world.warnings).toHaveLength(1);
    world.dispose();

    world = makeWorld({ workspaces: [workspace('w1', ['a'])], followError: new Error('follow down') });
    world.mount();
    await settle();
    expect(world.warnings.some((message) => message.includes('未读记录'))).toBe(true);
    world.dispose();

    world = makeWorld({ omit: ['workspaceRegistry', 'sessionController', 'typertGateway', 'sessionStatus'] });
    world.mount();
    world.emit('api-session/status', 'a', true);
    world.emit('agent/resumed', {});
    await settle();
    expect(world.snapshot()).toMatchObject({ ok: true, order: [] });
  });

  it('★ 卸载时清掉待触发的待处理刷新计时器', async () => {
    world = makeWorld({
      baseline: [session('a', 3), session('b', 2)],
      workspaces: [workspace('w1', ['a', 'b'])],
      pending: [{ event: 'approval/request', agentId: 'b' }],
    });
    world.mount();
    await settle();
    world.setPending([{ event: 'approval/request', agentId: 'b' }, { event: 'approval/request', agentId: 'a' }]);
    world.emit('agent/paused', { agent: { id: 'a' }, id: 'p1' });
    world.dispose();
    await vi.advanceTimersByTimeAsync(50);
    expect(world.order()).toEqual(['b', 'a']);
  });
});
