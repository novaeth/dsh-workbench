import { describe, expect, it } from 'vitest';
import type { EnvironmentView, SessionsSnapshot, SessionSummary, WorkspaceSnapshot } from '@dsh-workbench/shared';
import { createSuiteWorld } from '../shell/suite-world';
import type { PanelUnit } from '../shell/use-panels';

const sessions: SessionsSnapshot = {
  byId: {
    s1: {
      id: 's1',
      displayTitle: '一条会话',
      blank: false,
      running: false,
      updatedAt: 1,
      retainedBy: { mainView: 1 },
    },
  },
  projectionsBySession: {},
};

const workspaces: WorkspaceSnapshot = {
  items: [
    {
      workspaceId: 'w1',
      defaultEnvironmentId: 'env-1',
      path: '/tmp/demo',
      title: 'DEMO-PROJ',
      sessionIds: ['s1'],
      createdAt: 1,
      updatedAt: 2,
    },
    {
      workspaceId: 'w2',
      defaultEnvironmentId: 'env-2',
      path: '/tmp/empty',
      title: 'EMPTY-PROJ',
      sessionIds: [],
      createdAt: 3,
      updatedAt: 4,
    },
  ],
  archivedSessionIds: [],
  pinnedSessionIds: [],
};

const environments: readonly EnvironmentView[] = [
  {
    environmentId: 'env-1',
    resources: [
      { kind: 'dir', path: '/tmp/main' },
      { kind: 'dir', path: '/tmp/legacy' },
      { kind: 'dir', path: '/tmp/extra' },
    ],
    createdAt: '',
    updatedAt: '',
  },
  {
    environmentId: 'env-2',
    resources: [{ kind: 'dir', path: '/tmp/empty' }],
    createdAt: '',
    updatedAt: '',
  },
];

function sessionsWithCwd(cwd: string | undefined, id = 's1'): SessionsSnapshot {
  const row: SessionSummary = {
    id,
    displayTitle: '一条会话',
    blank: false,
    running: false,
    updatedAt: 1,
    retainedBy: { mainView: 1 },
    ...(cwd === undefined ? {} : { cwd }),
  };
  return { byId: { [id]: row }, projectionsBySession: {} };
}

const switched: WorkspaceSnapshot = {
  ...workspaces,
  items: [
    { ...workspaces.items[0]!, path: '/tmp/main' },
    workspaces.items[1]!,
  ],
};

const units: PanelUnit[] = [
  { id: 'issues', titleKey: 'issues.mine', shown: true, source: 'user', hasCard: true },
  { id: 'builds', titleKey: 'builds.title', shown: false, source: 'default', hasCard: true },
];

describe('createSuiteWorld', () => {
  it('★ 工作区**连 title 一起**下发（不再裁剪成 id + path）', () => {
    const world = createSuiteWorld({ workspaces, sessions, manifests: [], units, capabilities: null });

    expect(world.current.workspace?.title).toBe('DEMO-PROJ');
    expect(world.current.workspace?.path).toBe('/tmp/demo');
    expect(world.workspaces).toBe(workspaces);
    expect(world.sessions).toBe(sessions);
  });

  it('当前会话 = 主视图保留的那条；工作区是它所属的那个', () => {
    const world = createSuiteWorld({ workspaces, sessions, manifests: [], units, capabilities: null });

    expect(world.current.sessionId).toBe('s1');
    expect(world.current.workspace?.workspaceId).toBe('w1');
  });

  it('★ 当前会话在前时以会话所属项目为准，选中的项目只作兜底', () => {
    const world = createSuiteWorld({
      workspaces,
      sessions,
      manifests: [],
      units,
      capabilities: null,
      selectedWorkspaceId: 'w2',
    });

    expect(world.current.workspace?.workspaceId).toBe('w1');
    expect(world.current.sessionId).toBe('s1');
  });

  it('★ 没有当前会话或面板在前台时，选中的项目生效', () => {
    const empty = createSuiteWorld({
      workspaces,
      sessions: { byId: {}, projectionsBySession: {} },
      manifests: [],
      units,
      capabilities: null,
      selectedWorkspaceId: 'w2',
    });
    const panel = createSuiteWorld({
      workspaces,
      sessions,
      manifests: [],
      units,
      capabilities: null,
      selectedWorkspaceId: 'w2',
      panelActive: true,
    });

    expect(empty.current.workspace?.workspaceId).toBe('w2');
    expect(empty.current.sessionId).toBeNull();
    expect(panel.current.workspace?.workspaceId).toBe('w2');
    expect(panel.current.sessionId).toBeNull();
  });

  it('选中的项目已经不存在（工作区被删）→ 退回保留会话所属的那个，不是 null', () => {
    const world = createSuiteWorld({
      workspaces,
      sessions,
      manifests: [],
      units,
      capabilities: null,
      selectedWorkspaceId: 'w-gone',
    });

    expect(world.current.workspace?.workspaceId).toBe('w1');
  });

  it('没有会话 / 会话不属于任何工作区且没有 cwd → 两个字段都给 null（不猜）', () => {
    const empty = createSuiteWorld({
      workspaces: { items: [], archivedSessionIds: [], pinnedSessionIds: [] },
      sessions: { byId: {}, projectionsBySession: {} },
      manifests: [],
      units: null,
      capabilities: null,
    });

    expect(empty.current).toEqual({ sessionId: null, workspace: null });
    const orphan = createSuiteWorld({
      workspaces,
      sessions: sessionsWithCwd(undefined, 'orphan'),
      manifests: [],
      units: null,
      capabilities: null,
    });
    expect(orphan.current).toEqual({ sessionId: 'orphan', workspace: null });
  });

  it('★ 未分组会话有 cwd：给卡片一个只带目录的展示用工作区，路径取会话目录根', () => {
    const world = createSuiteWorld({
      workspaces,
      sessions: sessionsWithCwd('/tmp/extra/src', 'orphan'),
      environments,
      manifests: [],
      units,
      capabilities: null,
    });

    expect(world.current.sessionId).toBe('orphan');
    expect(world.current.workspace?.path).toBe('/tmp/extra');
    expect(world.current.workspace?.title).toBe('extra');
    expect(world.current.workspace?.workspaceId).toBe('');
    expect(world.current.workspace?.sessionIds).toEqual(['orphan']);
  });

  it('panelConfig 只放"配置里写着什么"（事实），不掺"该渲染哪些"（决策）', () => {
    const world = createSuiteWorld({ workspaces, sessions, manifests: [], units, capabilities: null });

    expect(world.panelConfig).toEqual({ shown: { issues: true, builds: false } });
    expect(world).not.toHaveProperty('visibleModules');
    expect(world).not.toHaveProperty('enabledUnits');
  });

  it('★ 读不到就说读不到：配置与能力都是 null，不用默认值兜底', () => {
    const world = createSuiteWorld({ workspaces, sessions, manifests: [], units: null, capabilities: null });

    expect(world.panelConfig).toBeNull();
    expect(world.capabilities).toBeNull();
  });

  it('能力探测与清单纯属透传（外壳不加工）', () => {
    const capabilities = { issues: { unit: 'issues', status: 'ok' } } as never;
    const manifests = [{ id: 'issues' }] as never;
    const world = createSuiteWorld({ workspaces, sessions, manifests, units, capabilities });

    expect(world.capabilities).toBe(capabilities);
    expect(world.manifests).toBe(manifests);
  });

  it('★ 当前会话在次要文件夹里工件：看板根用那个文件夹，工作区身份不变', () => {
    const world = createSuiteWorld({
      workspaces: switched,
      sessions: sessionsWithCwd('/tmp/extra/src'),
      environments,
      manifests: [],
      units,
      capabilities: null,
    });

    expect(world.current.workspace?.workspaceId).toBe('w1');
    expect(world.current.workspace?.title).toBe('DEMO-PROJ');
    expect(world.current.workspace?.sessionIds).toEqual(['s1']);
    expect(world.current.workspace?.path).toBe('/tmp/extra');
  });

  it('★ 主文件夹改了：旧会话仍读旧目录，新会话从新主文件夹开始', () => {
    const oldWorld = createSuiteWorld({
      workspaces: switched,
      sessions: sessionsWithCwd('/tmp/legacy'),
      environments,
      manifests: [],
      units,
      capabilities: null,
    });
    const newWorld = createSuiteWorld({
      workspaces: switched,
      sessions: sessionsWithCwd('/tmp/main'),
      environments,
      manifests: [],
      units,
      capabilities: null,
    });

    expect(oldWorld.current.workspace?.path).toBe('/tmp/legacy');
    expect(newWorld.current.workspace?.path).toBe('/tmp/main');
  });

  it('cwd 不在任何已登记文件夹里：根回退 cwd', () => {
    const world = createSuiteWorld({
      workspaces: switched,
      sessions: sessionsWithCwd('/tmp/elsewhere/work'),
      environments,
      manifests: [],
      units,
      capabilities: null,
    });

    expect(world.current.workspace?.path).toBe('/tmp/elsewhere/work');
  });

  it('没有 environment 数据且会话没有 cwd：回退主文件夹', () => {
    const world = createSuiteWorld({
      workspaces: switched,
      sessions: sessionsWithCwd(undefined),
      manifests: [],
      units,
      capabilities: null,
    });

    expect(world.current.workspace?.path).toBe('/tmp/main');
  });
});
