import { describe, expect, it, vi } from 'vitest';
import type { SessionStatus, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { UNGROUPED_GROUP_ID, type LongTaskPresence } from '@/modules/sessions';
import { createWorkspaceIntake, type WorkspaceIntakeInput } from '../workspace-state/workspace-intake';

const NO_LONG_TASKS: LongTaskPresence = {
  bySession: new Set(),
  byWorkspace: new Map(),
  waitingBySession: new Set(),
  waitingByWorkspace: new Map(),
  doneBySession: new Set(),
  doneByWorkspace: new Map(),
};

function session(id: string, patch: Partial<SessionsSnapshot['byId'][string]> = {}) {
  return { id, displayTitle: id, blank: false, running: false, updatedAt: 1, retainedBy: {}, ...patch };
}

const workspace: WorkspaceView = {
  workspaceId: 'w1',
  defaultEnvironmentId: 'env-1',
  path: '/tmp/demo',
  title: 'DEMO',
  sessionIds: ['s-old', 's-new'],
  createdAt: 1,
  updatedAt: 2,
};

const sessions: SessionsSnapshot = {
  byId: {
    's-old': session('s-old', { updatedAt: 1 }),
    's-new': session('s-new', { updatedAt: 2 }),
    's-sub': session('s-sub', { origin: 'subagent' }),
  },
  projectionsBySession: {},
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fixture(patch: Partial<WorkspaceIntakeInput> = {}) {
  const calls: string[] = [];
  const input: WorkspaceIntakeInput = {
    items: [workspace],
    sessions,
    statusById: new Map<string, SessionStatus>(),
    archivedIds: new Set<string>(),
    longTasks: NO_LONG_TASKS,
    ungroupedWorkspace: workspace,
    closeSearch: () => calls.push('close'),
    createWorkspace: async () => ({ workspaceId: 'w-new' }),
    pickDirectory: async () => '/tmp/new',
    openSession: (id) => calls.push(`open:${id}`),
    startSession: (id) => calls.push(`new:${id}`),
    ...patch,
  };
  const intake = createWorkspaceIntake(() => input);
  return { calls, input, intake };
}

describe('Workspace 添加与打开', () => {
  it('打开历史第一条，并先关闭搜索', () => {
    const { calls, intake } = fixture();
    intake.pickProject('w1');
    expect(calls).toEqual(['close', 'open:s-new']);
  });

  it('归档、空白与缺失工作区都沿用官方新会话回退', () => {
    const withBlank: SessionsSnapshot = {
      byId: { 's-blank': session('s-blank', { blank: true }), ...sessions.byId },
      projectionsBySession: {},
    };
    const onlyBlank = { ...workspace, sessionIds: ['s-blank'] };
    const { calls, intake } = fixture({
      items: [onlyBlank],
      sessions: withBlank,
      archivedIds: new Set(['s-old', 's-new']),
    });
    intake.pickProject('w1');
    intake.pickProject('w-missing');
    expect(calls).toEqual(['close', 'new:w1', 'close', 'new:w-missing']);
  });

  it('待处理会话优先于列表顺序', () => {
    const { calls, intake } = fixture({
      statusById: new Map<string, SessionStatus>([['s-old', { pendingInteraction: { kind: 'approval' } }]]),
    });
    intake.pickProject('w1');
    expect(calls).toEqual(['close', 'open:s-old']);
  });

  it('等待人的长任务压过未读完成与运行中', () => {
    const many = { ...workspace, sessionIds: ['s-wait', 's-done', 's-run'] };
    const rows: SessionsSnapshot = {
      byId: {
        's-wait': session('s-wait', { updatedAt: 3 }),
        's-done': session('s-done', { updatedAt: 9 }),
        's-run': session('s-run', { updatedAt: 8 }),
      },
      projectionsBySession: {},
    };
    const { calls, intake } = fixture({
      items: [many],
      sessions: rows,
      statusById: new Map<string, SessionStatus>([['s-done', { completionUnread: true }], ['s-run', { running: true }]]),
      longTasks: {
        ...NO_LONG_TASKS,
        bySession: new Set(['s-wait']),
        byWorkspace: new Map([['/tmp/demo', 1]]),
        waitingBySession: new Set(['s-wait']),
        waitingByWorkspace: new Map([['/tmp/demo', 1]]),
      },
    });
    intake.pickProject('w1');
    expect(calls).toEqual(['close', 'open:s-wait']);
  });

  it('未分组只打开组内会话，不启动新会话', () => {
    const { calls, intake } = fixture();
    intake.pickProject(UNGROUPED_GROUP_ID);
    expect(calls).toEqual(['close', 'open:s-new']);
  });

  it('目录添加期间忽略重复触发，创建后打开新 Workspace', async () => {
    const picked = deferred<string | null>();
    const created = deferred<{ workspaceId: string }>();
    const pickDirectory = vi.fn(() => picked.promise);
    const createWorkspace = vi.fn(() => created.promise);
    const { calls, intake } = fixture({ pickDirectory, createWorkspace });

    intake.addProject();
    intake.addProject();
    expect(pickDirectory).toHaveBeenCalledTimes(1);
    expect(intake.getSnapshot()).toEqual({ stage: 'picking', createFailed: false, installationPrompt: null });

    picked.resolve('/tmp/new');
    await Promise.resolve();
    expect(intake.getSnapshot().stage).toBe('creating');
    expect(await intake.adoptWorkspace('/tmp/other')).toBe(false);
    expect(createWorkspace).toHaveBeenCalledTimes(1);

    created.resolve({ workspaceId: 'w-new' });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(['close', 'new:w-new']);
    expect(intake.getSnapshot()).toEqual({ stage: 'idle', createFailed: false, installationPrompt: null });
  });

  it('取消目录选择回到空闲，不创建也不报错', async () => {
    const picked = deferred<string | null>();
    const createWorkspace = vi.fn();
    const { intake } = fixture({ pickDirectory: () => picked.promise, createWorkspace });
    intake.addProject();
    picked.resolve(null);
    await Promise.resolve();
    expect(intake.getSnapshot()).toEqual({ stage: 'idle', createFailed: false, installationPrompt: null });
    expect(createWorkspace).not.toHaveBeenCalled();
  });

  it('安装目录内被拒：弹确认，确认后带接受标志重发', async () => {
    const createWorkspace = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('refused'), {
        name: 'WorkspaceCreateError',
        rpcError: { code: 'workspace/installation-directory', message: 'inside', details: { path: '/tmp/new' } },
      }))
      .mockResolvedValueOnce({ workspaceId: 'w-new' });
    const { calls, intake } = fixture({ createWorkspace });
    const pending = intake.adoptWorkspace('/tmp/new');
    await Promise.resolve();
    await Promise.resolve();
    expect(intake.getSnapshot()).toEqual({ stage: 'creating', createFailed: false, installationPrompt: '/tmp/new' });
    expect(createWorkspace).toHaveBeenCalledTimes(1);
    expect(createWorkspace).toHaveBeenLastCalledWith('/tmp/new', undefined);
    intake.acceptInstallationDirectory();
    expect(await pending).toBe(true);
    expect(createWorkspace).toHaveBeenCalledTimes(2);
    expect(createWorkspace).toHaveBeenLastCalledWith('/tmp/new', { acceptInstallationDirectory: true });
    expect(calls).toEqual(['new:w-new']);
    expect(intake.getSnapshot()).toEqual({ stage: 'idle', createFailed: false, installationPrompt: null });
  });

  it('安装目录确认里选重新选择：重开目录选择并用新路径创建', async () => {
    const createWorkspace = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('refused'), {
        name: 'WorkspaceCreateError',
        rpcError: { code: 'workspace/installation-directory', message: 'inside' },
      }))
      .mockResolvedValueOnce({ workspaceId: 'w-other' });
    const pickDirectory = vi.fn(async () => '/tmp/other');
    const { calls, intake } = fixture({ createWorkspace, pickDirectory });
    const pending = intake.adoptWorkspace('/tmp/new');
    await Promise.resolve();
    await Promise.resolve();
    expect(intake.getSnapshot().installationPrompt).toBe('/tmp/new');
    intake.chooseAnotherDirectory();
    expect(await pending).toBe(true);
    expect(pickDirectory).toHaveBeenCalledTimes(1);
    expect(createWorkspace).toHaveBeenLastCalledWith('/tmp/other', undefined);
    expect(calls).toEqual(['new:w-other']);
    expect(intake.getSnapshot()).toEqual({ stage: 'idle', createFailed: false, installationPrompt: null });
  });

  it('安装目录确认里取消或卸载：不创建也不打开会话', async () => {
    const rejection = () => Object.assign(new Error('refused'), {
      name: 'WorkspaceCreateError',
      rpcError: { code: 'workspace/installation-directory', message: 'inside' },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const first = fixture({ createWorkspace: vi.fn().mockRejectedValueOnce(rejection()) });
    const pendingFirst = first.intake.adoptWorkspace('/tmp/new');
    await Promise.resolve();
    await Promise.resolve();
    first.intake.cancelInstallationDirectory();
    expect(await pendingFirst).toBe(false);
    expect(first.calls).toEqual([]);
    expect(first.intake.getSnapshot()).toEqual({ stage: 'idle', createFailed: false, installationPrompt: null });

    const second = fixture({ createWorkspace: vi.fn().mockRejectedValueOnce(rejection()) });
    const pendingSecond = second.intake.adoptWorkspace('/tmp/new');
    await Promise.resolve();
    await Promise.resolve();
    second.intake.dispose();
    expect(await pendingSecond).toBe(false);
    expect(second.calls).toEqual([]);
    warn.mockRestore();
  });

  it('其他创建失败不进安装目录确认', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const createWorkspace = vi.fn().mockRejectedValueOnce(Object.assign(new Error('other'), {
      name: 'WorkspaceCreateError',
      rpcError: { code: 'workspace/invalid-path', message: 'bad', details: { path: '/tmp/new' } },
    }));
    const { intake } = fixture({ createWorkspace });
    expect(await intake.adoptWorkspace('/tmp/new')).toBe(false);
    expect(intake.getSnapshot()).toEqual({ stage: 'idle', createFailed: true, installationPrompt: null });
    warning.mockRestore();
  });

  it('创建失败留在原入口，不打开会话', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const created = deferred<{ workspaceId: string }>();
    const { calls, intake } = fixture({ createWorkspace: () => created.promise });
    const pending = intake.adoptWorkspace('/tmp/new');
    created.reject(new Error('failed'));
    expect(await pending).toBe(false);
    expect(calls).toEqual([]);
    expect(intake.getSnapshot()).toEqual({ stage: 'idle', createFailed: true, installationPrompt: null });
    warning.mockRestore();
  });

  it('清理后的晚到创建结果不打开会话也不通知', async () => {
    const created = deferred<{ workspaceId: string }>();
    const { calls, intake } = fixture({ createWorkspace: () => created.promise });
    let notifications = 0;
    intake.subscribe(() => {
      notifications += 1;
    });
    const pending = intake.adoptWorkspace('/tmp/new');
    const before = notifications;
    intake.dispose();
    created.resolve({ workspaceId: 'w-new' });
    expect(await pending).toBe(false);
    expect(calls).toEqual([]);
    expect(notifications).toBe(before);
  });
});
