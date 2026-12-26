import { describe, expect, it } from 'vitest';
import type { EnvironmentView, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { currentContextOf } from '../current-context';

function workspace(id: string, sessionIds: readonly string[], path = `/w/${id}`): WorkspaceView {
  return {
    workspaceId: id,
    defaultEnvironmentId: `env-${id}`,
    path,
    title: id,
    sessionIds,
    createdAt: 1,
    updatedAt: 1,
  };
}

function snapshot(rows: Array<[string, number, string?]>): SessionsSnapshot {
  const byId: Record<string, SessionsSnapshot['byId'][string]> = {};
  for (const [id, mainViews, cwd] of rows) {
    byId[id] = {
      id,
      displayTitle: id,
      blank: false,
      running: false,
      updatedAt: 1,
      retainedBy: mainViews === 0 ? {} : { mainView: mainViews },
      ...(cwd === undefined ? {} : { cwd }),
    };
  }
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
  it('★ 当前会话属于 B：工作区与目录根都跟会话，即使选中项目是 A', () => {
    const context = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['sb', 1]]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: false,
    });

    expect(context.sessionId).toBe('sb');
    expect(context.workspace?.workspaceId).toBe('wb');
    expect(context.root).toBe('/w/b');
  });

  it('★ 面板在前台时没有当前会话：退回选中的项目', () => {
    const context = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['sb', 1]]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: true,
    });

    expect(context.sessionId).toBeNull();
    expect(context.workspace?.workspaceId).toBe('wa');
    expect(context.root).toBe(WA_PATH);
  });

  it('★ 没有当前会话：选中项目不在表里（或为空）时退回第一项；没有项目给 null', () => {
    const input = { workspaces: [A, B], sessions: snapshot([]), environments, panelActive: false };
    expect(currentContextOf({ ...input, selectedWorkspaceId: 'wb' }).workspace?.workspaceId).toBe('wb');
    expect(currentContextOf({ ...input, selectedWorkspaceId: 'gone' }).workspace?.workspaceId).toBe('wa');
    expect(currentContextOf({ ...input, selectedWorkspaceId: null }).workspace?.workspaceId).toBe('wa');
    const empty = currentContextOf({ ...input, workspaces: [], selectedWorkspaceId: null });
    expect(empty).toEqual({ sessionId: null, workspace: null, root: null });
  });

  it('★ 当前会话不在任何项目里：不再退回选中或第一个工作区；没有目录就都给 null', () => {
    const context = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['orphan', 1]]),
      environments,
      selectedWorkspaceId: 'wb',
      panelActive: false,
    });

    expect(context.sessionId).toBe('orphan');
    expect(context.workspace).toBeNull();
    expect(context.root).toBeNull();
  });

  it('★ 未分组会话的目录根跟它的 cwd：命中已登记文件夹取那个文件夹，否则取 cwd', () => {
    const inside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['orphan', 1, '/w/b/extra/src']]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: false,
    });
    const outside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['orphan', 1, '/elsewhere/work']]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: false,
    });

    expect(inside).toEqual({ sessionId: 'orphan', workspace: null, root: '/w/b/extra' });
    expect(outside).toEqual({ sessionId: 'orphan', workspace: null, root: '/elsewhere/work' });
  });

  it('★ 未分组会话的 cwd 为空或全是空白：目录根也给 null，不猜', () => {
    const blank = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['orphan', 1, '   ']]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: false,
    });
    const missing = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['orphan', 1]]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: false,
    });

    expect(blank).toEqual({ sessionId: 'orphan', workspace: null, root: null });
    expect(missing).toEqual({ sessionId: 'orphan', workspace: null, root: null });
  });

  it('★ 目录根取会话 cwd 所在的已登记文件夹；cwd 不在文件夹里就取 cwd', () => {
    const inside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['sb', 1, '/w/b/extra/src']]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: false,
    });
    const outside = currentContextOf({
      workspaces: [A, B],
      sessions: snapshot([['sb', 1, '/elsewhere/work']]),
      environments,
      selectedWorkspaceId: 'wa',
      panelActive: false,
    });

    expect(inside.root).toBe('/w/b/extra');
    expect(outside.root).toBe('/elsewhere/work');
  });
});
