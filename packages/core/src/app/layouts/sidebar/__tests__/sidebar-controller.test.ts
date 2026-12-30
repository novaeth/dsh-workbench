import { createElement as h, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  DshClientContext,
  DshContextMenus,
  DshContextMenuTarget,
  DshMenuActionView,
  DshMenuResolution,
  DshObservable,
  DshShortcutEntry,
  WorkspaceSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import { DIY_PRESET_ID } from '@dsh-workbench/shared';
import type { WorkspaceSnapshotSource } from '@/shared/api/workspace-snapshot';
import { createSidebarController } from '../sidebar-controller';
import type { WorkspaceMenuState } from '../workspace-menu/workspace-menu';

interface FakeStore<T> extends DshObservable<T> {
  set(next: T): void;
}

function fakeStore<T>(initial: T): FakeStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

function workspaceOf(workspaceId: string, path = `/w/${workspaceId}`): WorkspaceView {
  return {
    workspaceId,
    defaultEnvironmentId: 'env',
    path,
    title: workspaceId,
    sessionIds: [],
    createdAt: 0,
    updatedAt: 0,
  };
}

interface CtxOptions {
  readonly panels?: readonly { options: Record<string, unknown> }[];
  readonly panelActions?: readonly { options: Record<string, unknown> }[];
  readonly menu?: DshContextMenus;
  readonly shortcuts?: readonly DshShortcutEntry[];
  readonly canDelete?: boolean;
  readonly searchStream?: unknown;
  readonly workspaces?: readonly WorkspaceView[];
}

function fakeCtx(options: CtxOptions = {}) {
  const catalog = fakeStore<readonly DshShortcutEntry[]>(options.shortcuts ?? []);
  const deleteSource = fakeStore(options.canDelete ?? true);
  const slotSubscriptions: { name: string; listener: () => void; off: ReturnType<typeof vi.fn> }[] = [];
  const calls = {
    openSession: vi.fn(),
    pickDirectory: vi.fn(async () => '/picked'),
    startSession: vi.fn(),
    toggleSidebar: vi.fn(),
    selectPanel: vi.fn(),
    deleteWorkspace: vi.fn(async () => undefined),
    createWorkspace: vi.fn(async (input: { path: string; acceptInstallationDirectory?: boolean }) => ({ workspaceId: `id:${input.path}` })),
    searchStream: vi.fn((request: unknown, signal: unknown) => ({ request, signal })),
  };
  const services: Record<string, unknown> = {
    contextMenus: options.menu,
    shortcuts: { catalog },
    remoteAccess: {
      source: () => deleteSource,
    },
    sessions: { searchStream: calls.searchStream },
  };
  const ctx = {
    get: (name: string) => services[name],
    slots: {
      entriesOfSlot: (name: string) =>
        name === 'sidebar.panellist' ? (options.panels ?? []) : name === 'sidebar.panellist.actions' ? (options.panelActions ?? []) : [],
      subscribe: (name: string, listener: () => void) => {
        const off = vi.fn();
        slotSubscriptions.push({ name, listener, off });
        return off;
      },
    },
    workspaces: { delete: calls.deleteWorkspace, create: calls.createWorkspace },
    uiWorkspace: {
      openSession: calls.openSession,
      pickDirectory: calls.pickDirectory,
      startSession: calls.startSession,
    },
    layout: { toggleSidebar: calls.toggleSidebar, selectPanel: calls.selectPanel },
  };
  const snapshots: WorkspaceSnapshotSource = {
    workspaces: fakeStore<WorkspaceSnapshot>({ items: [...(options.workspaces ?? [])] } as unknown as WorkspaceSnapshot),
    environments: fakeStore([]),
  };
  return { ctx: ctx as unknown as DshClientContext, snapshots, calls, catalog, deleteSource, slotSubscriptions };
}

function fakeMenu(): {
  menus: DshContextMenus;
  active: FakeStore<DshContextMenuTarget | null>;
  opener: FakeStore<string | null>;
  actions: FakeStore<readonly DshMenuActionView[]>;
  open: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  disposed: () => boolean;
} {
  const active = fakeStore<DshContextMenuTarget | null>(null);
  const opener = fakeStore<string | null>(null);
  const actions = fakeStore<readonly DshMenuActionView[]>([]);
  let disposed = false;
  const open = vi.fn((target: DshContextMenuTarget) => {
    active.set(target);
  });
  const close = vi.fn(() => {
    active.set(null);
  });
  const menus = {
    active,
    opener,
    resolve: () =>
      ({
        source: actions,
        ready: Promise.resolve(),
        select: () => {},
        dispose: () => {
          disposed = true;
        },
      }) as unknown as DshMenuResolution,
    open,
    close,
  } as unknown as DshContextMenus;
  return { menus, active, opener, actions, open, close, disposed: () => disposed };
}

function renderValue(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

describe('侧栏控制器：面板列表与订阅', () => {
  it('★ listPanels 按 order 排好，缺省值补齐', () => {
    const { ctx, snapshots } = fakeCtx({
      panels: [
        { options: { id: 'late', order: 5, label: '后' } },
        { options: { key: 'early', label: '先' } },
      ],
    });
    const sidebar = createSidebarController(ctx, snapshots);
    expect(sidebar.listPanels()).toEqual([
      { id: 'early', order: 0, label: '先' },
      { id: 'late', order: 5, label: '后' },
    ]);
  });

  it('★ hasPanelActions 看 actions 槽有没有东西', () => {
    expect(createSidebarController(fakeCtx().ctx, fakeCtx().snapshots).hasPanelActions()).toBe(false);
    const withActions = fakeCtx({ panelActions: [{ options: { id: 'a' } }] });
    expect(createSidebarController(withActions.ctx, withActions.snapshots).hasPanelActions()).toBe(true);
  });

  it('★ subscribePanels 同时盯两个槽，退订时两个都退', () => {
    const { ctx, snapshots, slotSubscriptions } = fakeCtx();
    const sidebar = createSidebarController(ctx, snapshots);
    const off = sidebar.subscribePanels(() => {});
    expect(slotSubscriptions.map((one) => one.name)).toEqual(['sidebar.panellist', 'sidebar.panellist.actions']);
    off();
    for (const one of slotSubscriptions) expect(one.off).toHaveBeenCalledTimes(1);
  });
});

describe('侧栏控制器：动作落到官方服务', () => {
  it('★ 打开会话 / 选目录 / 折叠 / 选面板 / 建工作区 各走各的服务', async () => {
    const { ctx, snapshots, calls } = fakeCtx();
    const sidebar = createSidebarController(ctx, snapshots);
    sidebar.openSession('s1');
    expect(calls.openSession).toHaveBeenCalledWith('s1');
    await expect(sidebar.pickDirectory()).resolves.toBe('/picked');
    sidebar.toggleSidebar();
    expect(calls.toggleSidebar).toHaveBeenCalledTimes(1);
    sidebar.selectPanel('market');
    sidebar.selectPanel(null);
    expect(calls.selectPanel.mock.calls).toEqual([['market'], [null]]);
    await expect(sidebar.createWorkspace('/x')).resolves.toEqual({ workspaceId: 'id:/x' });
    expect(calls.createWorkspace).toHaveBeenLastCalledWith({ path: '/x' });
    await expect(sidebar.createWorkspace('/x', { acceptInstallationDirectory: true })).resolves.toEqual({ workspaceId: 'id:/x' });
    expect(calls.createWorkspace).toHaveBeenLastCalledWith({ path: '/x', acceptInstallationDirectory: true });
  });

  it('★ 删工作区：成功给 true，抛错吞成 false 不冒泡', async () => {
    const { ctx, snapshots, calls } = fakeCtx();
    const sidebar = createSidebarController(ctx, snapshots);
    await expect(sidebar.deleteWorkspace('w1')).resolves.toBe(true);
    expect(calls.deleteWorkspace).toHaveBeenCalledWith('w1');
    calls.deleteWorkspace.mockRejectedValueOnce(new Error('nope'));
    await expect(sidebar.deleteWorkspace('w1')).resolves.toBe(false);
  });

  it('★ 新会话：无工作区交给官方回落；普通工作区只带 id；提示词照带', () => {
    const { ctx, snapshots, calls } = fakeCtx({ workspaces: [workspaceOf('w1')] });
    const sidebar = createSidebarController(ctx, snapshots);
    sidebar.startSession(undefined);
    sidebar.startSession('w1');
    expect(calls.startSession.mock.calls).toEqual([[undefined], ['w1']]);
  });

  it('★ 工坊在工作区列表里就带上 DIY 预设', () => {
    const workshop = workspaceOf('w1', '/w/workbench/diy');
    const { ctx, snapshots, calls } = fakeCtx({ workspaces: [workshop] });
    const sidebar = createSidebarController(ctx, snapshots);
    sidebar.startSession('w1');
    expect(calls.startSession).toHaveBeenCalledWith('w1', { agentPreset: DIY_PRESET_ID });
  });
});

describe('侧栏控制器：会话搜索直通官方 searchStream', () => {
  it('★ 请求原样转过去，seen 收窄成 SessionId 列表', () => {
    const { ctx, snapshots, calls } = fakeCtx();
    const sidebar = createSidebarController(ctx, snapshots);
    const signal = new AbortController().signal;
    sidebar.searchSessions({ query: 'abc', archived: 'exclude', expanded: true, seen: ['s1'], continuation: false }, signal);
    expect(calls.searchStream).toHaveBeenCalledWith(
      { query: 'abc', archived: 'exclude', expanded: true, seen: ['s1'], continuation: false },
      signal,
    );
  });

  it('★ 没传的可选项不补 undefined 字段', () => {
    const { ctx, snapshots, calls } = fakeCtx();
    const sidebar = createSidebarController(ctx, snapshots);
    sidebar.searchSessions({ query: 'x' }, new AbortController().signal);
    expect(calls.searchStream.mock.calls[0]?.[0]).toEqual({ query: 'x' });
  });

  it('★ sessions 服务缺席时直接报错', () => {
    const { ctx, snapshots } = fakeCtx();
    (ctx as unknown as { get: (name: string) => unknown }).get = (name) =>
      name === 'sessions' ? undefined : undefined;
    const sidebar = createSidebarController(ctx, snapshots);
    expect(() => sidebar.searchSessions({ query: 'x' }, new AbortController().signal)).toThrow('sessions service unavailable');
  });
});

describe('侧栏控制器：四个源变成 selector hook', () => {
  it('★ 快捷键读官方目录，没有目录就空数组；会话菜单目标读 active', () => {
    const row = { id: 'session.new', keys: 'Cmd+N', aria: 'Meta+N' } as unknown as DshShortcutEntry;
    const menu = fakeMenu();
    const { ctx, snapshots } = fakeCtx({ shortcuts: [row], menu: menu.menus });
    const sidebar = createSidebarController(ctx, snapshots);
    const target: DshContextMenuTarget = { kind: 'session', value: { sessionId: 's1', displayTitle: 't' } } as unknown as DshContextMenuTarget;
    menu.active.set(target);
    function Probe() {
      const found = sidebar.useShortcuts((rows) => rows.find((one) => one.id === 'session.new'));
      const active = sidebar.useSessionMenuTarget((value) => value?.kind ?? 'none');
      const opener = sidebar.useSessionMenuOpener((value) => value ?? 'no-opener');
      return h('span', null, `${found?.keys ?? 'none'}|${active}|${opener}`);
    }
    expect(renderValue(h(Probe))).toBe('<span>Cmd+N|session|no-opener</span>');
  });

  it('★ 一条服务都没有时四个源都有兜底，不崩', () => {
    const { ctx, snapshots } = fakeCtx();
    const sidebar = createSidebarController(ctx, snapshots);
    function Probe() {
      const count = sidebar.useShortcuts((rows) => rows.length);
      const active = sidebar.useSessionMenuTarget((value) => value ?? null);
      const opener = sidebar.useSessionMenuOpener((value) => value ?? null);
      const menu = sidebar.useWorkspaceMenu((state) => state.workspaceId ?? null);
      return h('span', null, `${count}|${String(active)}|${String(opener)}|${String(menu)}`);
    }
    expect(renderValue(h(Probe))).toBe('<span>0|null|null|null</span>');
  });
});

describe('侧栏控制器：工作区菜单', () => {
  it('★ 打开走官方 contextMenus.open（kind=workspace + 目录名兜底 + 指针位置）', () => {
    const menu = fakeMenu();
    const workspace = { ...workspaceOf('w1', '/w/alpha'), title: '' };
    const { ctx, snapshots } = fakeCtx({ menu: menu.menus });
    const sidebar = createSidebarController(ctx, snapshots);
    sidebar.openWorkspaceMenu(workspace, { point: { x: 12, y: 34 }, align: 'end', mode: 'open' });
    expect(menu.open).toHaveBeenCalledWith(
      { kind: 'workspace', value: { workspaceId: 'w1', path: '/w/alpha', displayTitle: 'alpha' } },
      { x: 12, y: 34 },
    );
  });

  it('★ 同一个工作区再点就关（toggle），换一个才重开', () => {
    const menu = fakeMenu();
    const { ctx, snapshots } = fakeCtx({ menu: menu.menus });
    const sidebar = createSidebarController(ctx, snapshots);
    const first = workspaceOf('w1');
    sidebar.openWorkspaceMenu(first, { point: { x: 0, y: 0 }, align: 'start', mode: 'open' });
    sidebar.openWorkspaceMenu(first, { point: { x: 0, y: 0 }, align: 'end', mode: 'toggle' });
    expect(menu.close).toHaveBeenCalledTimes(1);
    expect(menu.open).toHaveBeenCalledTimes(1);
  });

  it('★ 菜单状态通过 useWorkspaceMenu 读出来；菜单里列出删除项才认删除请求', () => {
    const menu = fakeMenu();
    const { ctx, snapshots, deleteSource } = fakeCtx({ menu: menu.menus, workspaces: [workspaceOf('w1')] });
    const sidebar = createSidebarController(ctx, snapshots);
    const deletion: DshMenuActionView = { id: 'workspace.delete/delete', label: '删除工作区', danger: true };
    menu.open.mockImplementation((target: DshContextMenuTarget) => {
      menu.active.set(target);
      menu.actions.set([deletion]);
    });
    deleteSource.set(false);
    sidebar.openWorkspaceMenu(workspaceOf('w1'), { point: { x: 0, y: 0 }, align: 'start', mode: 'open' });
    let seen: WorkspaceMenuState | undefined;
    function Probe() {
      const state = sidebar.useWorkspaceMenu((one) => one);
      seen = state;
      return h('span', null, `${state.workspaceId}|${state.deleteTarget?.label ?? 'none'}`);
    }
    expect(renderValue(h(Probe))).toBe('<span>w1|删除工作区</span>');
    expect(seen?.deleteTarget).toEqual({ label: '删除工作区', index: 0 });
    sidebar.dismissWorkspaceDelete();
    menu.active.set(null);
    expect(menu.disposed()).toBe(true);
  });
});