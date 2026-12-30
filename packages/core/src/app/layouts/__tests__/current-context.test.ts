import { describe, expect, it } from 'vitest';
import type { EnvironmentView, SessionId, SessionSummary, SessionsSnapshot, WorkspaceSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { currentContextOf, currentContextViewOf } from '../current-context';

function workspace(
  id: string,
  sessionIds: readonly string[],
  path = `/w/${id}`,
  createdAt = 1,
): WorkspaceView {
  return {
    workspaceId: id,
    defaultEnvironmentId: `env-${id}`,
    path,
    title: id,
    sessionIds,
    createdAt,
    updatedAt: createdAt,
  };
}

function summary(id: string, patch: Partial<SessionSummary> = {}): SessionSummary {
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

function snapshot(rows: readonly SessionSummary[]): SessionsSnapshot {
  const byId: Record<string, SessionSummary> = {};
  for (const row of rows) byId[row.id] = row;
  return { byId, projectionsBySession: {} };
}

const WA_PATH = '/w/wa';
const A = workspace('wa', ['sa'], WA_PATH);
const B = workspace('wb', ['sb'], '/w/b');
const environments: readonly EnvironmentView[] = [
  {
    environmentId: 'env-wb',
    resources: [
      { kind: 'dir', path: '/w/b' },
      { kind: 'dir', path: '/w/b/extra' },
    ],
    createdAt: '',
    updatedAt: '',
  },
];

describe('currentContextOf', () => {
  it('★ 当前会话属于 B：工作区与目录根都跟会话，最近活动的工作区不抢', () => {
    const context = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([
        summary('sa', { updatedAt: 100 }),
        summary('sb', { updatedAt: 1, retainedBy: { mainView: 1 } }),
      ]),
      environments,
    });

    expect(context.sessionId).toBe('sb');
    expect(context.workspace?.workspaceId).toBe('wb');
    expect(context.root).toBe('/w/b');
  });

  it('★ 当前会话是子代理：工作区跟父会话；返回的仍是当前会话 id', () => {
    const context = currentContextOf({
      workspaces: [workspace('wa', ['parent'], WA_PATH)],
      sessions: snapshot([
        summary('parent'),
        summary('child', {
          origin: 'subagent',
          parentId: 'parent' as SessionId,
          retainedBy: { mainView: 1 },
          cwd: '/w/wa/child',
        }),
      ]),
      environments,
    });

    expect(context.sessionId).toBe('child');
    expect(context.workspace?.workspaceId).toBe('wa');
  });

  it('★ 没有当前会话：取最近活动的工作区（会话 updatedAt 最新）', () => {
    const context = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([summary('sa', { updatedAt: 10 }), summary('sb', { updatedAt: 20 })]),
      environments,
    });

    expect(context).toEqual({ sessionId: null, workspace: B, root: '/w/b' });
  });

  it('★ 没有会话的活动：按工作区 createdAt 取最新，不看 updatedAt；同一时间保持工作区顺序', () => {
    const older = workspace('wa', [], WA_PATH, 5);
    const newer = workspace('wb', [], '/w/b', 9);
    const laterButCreatedEarlier = { ...workspace('wb', [], '/w/b', 1), updatedAt: 100 };
    const first = workspace('wa', [], WA_PATH, 5);
    const tied = workspace('wb', [], '/w/b', 5);

    expect(
      currentContextOf({ workspaces: [older, newer], sessions: snapshot([]), environments }).workspace
        ?.workspaceId,
    ).toBe('wb');
    expect(
      currentContextOf({
        workspaces: [older, laterButCreatedEarlier],
        sessions: snapshot([]),
        environments,
      }).workspace?.workspaceId,
    ).toBe('wa');
    expect(
      currentContextOf({ workspaces: [first, tied], sessions: snapshot([]), environments }).workspace
        ?.workspaceId,
    ).toBe('wa');
  });

  it('★ 工作区为空：两个字段都给 null，不造一个工作区', () => {
    const context = currentContextOf({
      workspaces: [],
      sessions: snapshot([]),
      environments,
    });

    expect(context).toEqual({ sessionId: null, workspace: null, root: null });
  });

  it('★ 当前会话不在任何项目里：不退回最近活动的工作区；没有目录就都给 null', () => {
    const context = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([summary('orphan', { retainedBy: { mainView: 1 } })]),
      environments,
    });

    expect(context.sessionId).toBe('orphan');
    expect(context.workspace).toBeNull();
    expect(context.root).toBeNull();
  });

  it('★ 未分组会话的目录根跟它的 cwd：命中已登记文件夹取那个文件夹，否则取 cwd', () => {
    const inside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([
        summary('orphan', { retainedBy: { mainView: 1 }, cwd: '/w/b/extra/src' }),
      ]),
      environments,
    });
    const outside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([
        summary('orphan', { retainedBy: { mainView: 1 }, cwd: '/elsewhere/work' }),
      ]),
      environments,
    });

    expect(inside).toEqual({ sessionId: 'orphan', workspace: null, root: '/w/b/extra' });
    expect(outside).toEqual({ sessionId: 'orphan', workspace: null, root: '/elsewhere/work' });
  });

  it('★ 未分组会话的 cwd 为空或全是空白：目录根也给 null，不猜', () => {
    const blank = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([summary('orphan', { retainedBy: { mainView: 1 }, cwd: '   ' })]),
      environments,
    });
    const missing = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([summary('orphan', { retainedBy: { mainView: 1 } })]),
      environments,
    });

    expect(blank).toEqual({ sessionId: 'orphan', workspace: null, root: null });
    expect(missing).toEqual({ sessionId: 'orphan', workspace: null, root: null });
  });

  it('★ 目录根取会话 cwd 所在的已登记文件夹；cwd 不在文件夹里就取 cwd', () => {
    const inside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([
        summary('sb', { retainedBy: { mainView: 1 }, cwd: '/w/b/extra/src' }),
      ]),
      environments,
    });
    const outside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([
        summary('sb', { retainedBy: { mainView: 1 }, cwd: '/elsewhere/work' }),
      ]),
      environments,
    });

    expect(inside.root).toBe('/w/b/extra');
    expect(outside.root).toBe('/elsewhere/work');
  });
});

describe('currentContextViewOf', () => {
  function ready(items: readonly WorkspaceView[], phase?: WorkspaceSnapshot['phase']): WorkspaceSnapshot {
    return {
      items,
      archivedSessionIds: [],
      pinnedSessionIds: [],
      ...(phase === undefined ? {} : { phase }),
    };
  }

  it('★ 待定快照字段清空、pending 为真、noProject 不成立', () => {
    const view = currentContextViewOf({
      workspaces: ready([A, B], 'pending'),
      sessions: snapshot([summary('sb', { retainedBy: { mainView: 1 } })]),
      environments,
    });

    expect(view).toEqual({ sessionId: null, workspace: null, root: null, noProject: false, pending: true });
  });

  it('★ 就绪快照与解析同结果：孤儿会话无项目无根', () => {
    const view = currentContextViewOf({
      workspaces: ready([A, B], 'ready'),
      sessions: snapshot([summary('orphan', { retainedBy: { mainView: 1 } })]),
      environments,
    });

    expect(view).toEqual({ sessionId: 'orphan', workspace: null, root: null, noProject: true, pending: false });
  });

  it('★ 就绪快照：工作区与目录根照解析，noProject 为假', () => {
    const view = currentContextViewOf({
      workspaces: ready([A, B], 'ready'),
      sessions: snapshot([summary('sb', { retainedBy: { mainView: 1 } })]),
      environments,
    });

    expect(view.sessionId).toBe('sb');
    expect(view.workspace?.workspaceId).toBe('wb');
    expect(view.root).toBe('/w/b');
    expect(view.noProject).toBe(false);
    expect(view.pending).toBe(false);
  });
});
