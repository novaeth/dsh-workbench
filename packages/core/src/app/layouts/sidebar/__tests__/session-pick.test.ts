import { describe, expect, it } from 'vitest';
import type { SessionStatus, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import type { LongTaskPresence } from '@/modules/sessions';
import { firstSessionIdOf, openAddedProject, openPickedProject } from '../session/session-pick';

const NO_LONG_TASKS: LongTaskPresence = {
  bySession: new Set(),
  byWorkspace: new Map(),
  waitingBySession: new Set(),
  waitingByWorkspace: new Map(),
  doneBySession: new Set(),
  doneByWorkspace: new Map(),
};

function session(id: string, patch: Partial<SessionsSnapshot['byId'][string]> = {}) {
  return {
    id,
    displayTitle: id,
    blank: false,
    running: false,
    updatedAt: 1,
    retainedBy: {},
    ...patch,
  };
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

describe('firstSessionIdOf（切项目打开哪条会话）', () => {
  it('★ 有历史会话 → 打开**列表里第一条**（与侧栏同一顺序 = 最近更新的那条，不是 members 数组的第一条）', () => {
    expect(firstSessionIdOf(workspace, sessions, new Set())).toBe('s-new');
  });

  it('第一条归档了 → 落到下一条（归档行在列表里也不显示）', () => {
    expect(firstSessionIdOf(workspace, sessions, new Set(['s-old']))).toBe('s-new');
  });

  it('★ 顶上那条是**空白会话**时不选它：历史优先（旧行为留下的空白会占掉"第一条"）', () => {
    const withBlank: SessionsSnapshot = {
      byId: { 's-blank': session('s-blank', { blank: true }), ...sessions.byId },
      projectionsBySession: {},
    };
    const ws: WorkspaceView = { ...workspace, sessionIds: ['s-blank', 's-old', 's-new'] };

    expect(firstSessionIdOf(ws, withBlank, new Set())).toBe('s-new');
    const onlyBlank: WorkspaceView = { ...workspace, sessionIds: ['s-blank'] };
    expect(firstSessionIdOf(onlyBlank, withBlank, new Set())).toBeNull();
  });

  it('★ 一条会话都没有（或全被过滤）→ null（调用方据此"新会话"）', () => {
    const empty: WorkspaceView = { ...workspace, sessionIds: [] };
    expect(firstSessionIdOf(empty, sessions, new Set())).toBeNull();
    expect(firstSessionIdOf(workspace, sessions, new Set(['s-old', 's-new']))).toBeNull();
    const onlySub: WorkspaceView = { ...workspace, sessionIds: ['s-sub'] };
    expect(firstSessionIdOf(onlySub, sessions, new Set())).toBeNull();
  });

  it('工作区找不到（或被删）→ null，不猜', () => {
    expect(firstSessionIdOf(null, sessions, new Set())).toBeNull();
  });

  it('★ 那一下的动作：有历史 → `openSession(第一条)`；没有 → `startSession(工作区)`', () => {
    const calls: string[] = [];
    const deps = {
      items: [workspace],
      sessions,
      statusById: new Map<string, SessionStatus>(),
      archivedIds: new Set<string>(),
      longTasks: NO_LONG_TASKS,
      openSession: (id: string) => calls.push(`open:${id}`),
      startSession: (id: string) => calls.push(`new:${id}`),
    };

    openPickedProject({ ...deps, workspaceId: 'w1' });
    openPickedProject({ ...deps, workspaceId: 'w2' });

    expect(calls).toEqual(['open:s-new', 'new:w2']);
  });

  it('★ 有"要你看的"会话时优先它，而不是第一条（用户：优先切到通知的那条会话）', () => {
    const calls: string[] = [];
    const deps = {
      items: [workspace],
      sessions,
      statusById: new Map<string, SessionStatus>([['s-old', { pendingInteraction: { kind: 'approval' } }]]),
      archivedIds: new Set<string>(),
      longTasks: NO_LONG_TASKS,
      openSession: (id: string) => calls.push(`open:${id}`),
      startSession: (id: string) => calls.push(`new:${id}`),
    };

    openPickedProject({ ...deps, workspaceId: 'w1' });

    expect(calls).toEqual(['open:s-old']);
  });

  it('★ 两档都有时先"等你看"（warning 压过 done），**在跑最低**', () => {
    const three: WorkspaceView = { ...workspace, sessionIds: ['s-run', 's-done', 's-wait'] };
    const many: SessionsSnapshot = {
      byId: {
        's-run': session('s-run', { updatedAt: 9 }),
        's-done': session('s-done', { updatedAt: 8 }),
        's-wait': session('s-wait', { updatedAt: 7 }),
      },
      projectionsBySession: {},
    };
    const calls: string[] = [];
    const deps = {
      items: [three],
      sessions: many,
      statusById: new Map<string, SessionStatus>([
        ['s-run', { running: true }],
        ['s-done', { running: false, completionUnread: true }],
        ['s-wait', { pendingInteraction: { kind: 'question' } }],
      ]),
      archivedIds: new Set<string>(),
      longTasks: NO_LONG_TASKS,
      openSession: (id: string) => calls.push(`open:${id}`),
      startSession: (id: string) => calls.push(`new:${id}`),
    };

    openPickedProject({ ...deps, workspaceId: 'w1' });

    expect(calls).toEqual(['open:s-wait']);
  });

  it('★ 没有"要你看的"时落到**在跑的那条**（更新更近的 idle 会话抢不走它）', () => {
    const calls: string[] = [];
    const running: WorkspaceView = { ...workspace, sessionIds: ['s-run', 's-idle'] };
    const many: SessionsSnapshot = {
      byId: {
        's-run': session('s-run', { updatedAt: 3 }),
        's-idle': session('s-idle', { updatedAt: 9 }),
      },
      projectionsBySession: {},
    };

    openPickedProject({
      items: [running],
      sessions: many,
      statusById: new Map<string, SessionStatus>([['s-run', { running: true }]]),
      archivedIds: new Set<string>(),
      longTasks: NO_LONG_TASKS,
      openSession: (id) => calls.push(`open:${id}`),
      startSession: (id) => calls.push(`new:${id}`),
      workspaceId: 'w1',
    });

    expect(calls).toEqual(['open:s-run']);
  });

  it('★ 长任务在跑的那条会话也算"在跑"、也挑得到（它是最低那一档里的）', () => {
    const calls: string[] = [];
    const busy: WorkspaceView = { ...workspace, sessionIds: ['s-task', 's-idle'] };
    const many: SessionsSnapshot = {
      byId: {
        's-task': session('s-task', { updatedAt: 3 }),
        's-idle': session('s-idle', { updatedAt: 9 }),
      },
      projectionsBySession: {},
    };

    openPickedProject({
      items: [busy],
      sessions: many,
      statusById: new Map<string, SessionStatus>(),
      archivedIds: new Set<string>(),
      longTasks: {
        bySession: new Set(['s-task']),
        byWorkspace: new Map([['/tmp/demo', 1]]),
        waitingBySession: new Set(),
        waitingByWorkspace: new Map(),
        doneBySession: new Set(),
        doneByWorkspace: new Map(),
      },
      openSession: (id) => calls.push(`open:${id}`),
      startSession: (id) => calls.push(`new:${id}`),
      workspaceId: 'w1',
    });

    expect(calls).toEqual(['open:s-task']);
  });

  it('★★ 停在等人的长任务那条会话挑得到，且压过"跑完没看"与在跑（warning 那一档）', () => {
    const calls: string[] = [];
    const many: WorkspaceView = { ...workspace, sessionIds: ['s-wait', 's-done', 's-run'] };
    const rows: SessionsSnapshot = {
      byId: {
        's-wait': session('s-wait', { updatedAt: 3 }),
        's-done': session('s-done', { updatedAt: 9 }),
        's-run': session('s-run', { updatedAt: 8 }),
      },
      projectionsBySession: {},
    };

    openPickedProject({
      items: [many],
      sessions: rows,
      statusById: new Map<string, SessionStatus>([
        ['s-done', { completionUnread: true }],
        ['s-run', { running: true }],
      ]),
      archivedIds: new Set<string>(),
      longTasks: {
        bySession: new Set(['s-wait']),
        byWorkspace: new Map([['/tmp/demo', 1]]),
        waitingBySession: new Set(['s-wait']),
        waitingByWorkspace: new Map([['/tmp/demo', 1]]),
        doneBySession: new Set(),
        doneByWorkspace: new Map(),
      },
      openSession: (id) => calls.push(`open:${id}`),
      startSession: (id) => calls.push(`new:${id}`),
      workspaceId: 'w1',
    });

    expect(calls).toEqual(['open:s-wait']);
  });
});

describe('外部添加入口：选中后直接走官方 startSession', () => {
  it('★ 先选中，再 startSession（空白复用与 preset 交给官方）', () => {
    const calls: string[] = [];

    openAddedProject({
      workspaceId: 'w1',
      onSelected: (id) => calls.push('select:' + id),
      startSession: (id) => calls.push('new:' + id),
    });

    expect(calls).toEqual(['select:w1', 'new:w1']);
  });

  it('★ 新工作区还没进快照也照样选中并 startSession（由官方决定复用哪条空白）', () => {
    const calls: string[] = [];

    openAddedProject({
      workspaceId: 'w-new',
      onSelected: (id) => calls.push('select:' + id),
      startSession: (id) => calls.push('new:' + id),
    });

    expect(calls).toEqual(['select:w-new', 'new:w-new']);
  });
});
