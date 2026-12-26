import { describe, expect, it } from 'vitest';
import type { EnvironmentView, SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  UNGROUPED_GROUP_ID,
  UNGROUPED_LABEL_KEY,
  sessionGroupEntriesOf,
  sessionGroupOf,
  sessionGroupSceneOf,
  unassignedSessionIds,
} from '../session-groups';
import { displayWorkspaceOf, sessionGroupRootOf } from '../session-group-paths';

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

const environments: readonly EnvironmentView[] = [
  {
    environmentId: 'env-wb',
    resources: [
      { kind: 'dir', path: '/w/wb' },
      { kind: 'dir', path: '/w/wb/extra' },
    ],
    createdAt: '',
    updatedAt: '',
  },
];

describe('sessionGroupEntriesOf', () => {
  it('★ 按工作区顺序收会话；归档、未准入与已出现的 id 不重复收；未分组行带标记', () => {
    const entries = sessionGroupEntriesOf({
      workspaces: [
        { workspaceId: 'wa', label: '甲', sessionIds: ['a', 'archived', 'a', 'sub'] },
        { workspaceId: 'wb', label: '乙', sessionIds: ['a', 'b'] },
      ],
      archivedIds: new Set(['archived']),
      admitted: (id) => id !== 'sub',
      unassignedIds: ['b', 'loose', 'archived', 'sub'],
    });

    expect(entries).toEqual([
      { id: 'a', workspaceId: 'wa', workspace: '甲' },
      { id: 'b', workspaceId: 'wb', workspace: '乙' },
      { id: 'loose', workspaceId: UNGROUPED_GROUP_ID, workspace: '', ungrouped: true },
    ]);
  });
});

describe('UNGROUPED_LABEL_KEY', () => {
  it('★ 未分组的显示标签键由分组模块给出', () => {
    expect(UNGROUPED_LABEL_KEY).toBe('session.group.ungrouped');
  });
});

describe('unassignedSessionIds', () => {
  it('★ 只有没有任何工作区认领的会话才算未分组，保持候选顺序', () => {
    expect(
      unassignedSessionIds([{ sessionIds: ['a', 'b'] }, { sessionIds: ['c'] }], ['c', 'a', 'loose', 'b']),
    ).toEqual(['loose']);
  });
});

describe('sessionGroupSceneOf', () => {
  it('★ 未分组组由快照派生：没有工作区认领的会话才进，归档与空白不撑起可见组', () => {
    const wa = workspace('wa', ['a']);
    const scene = sessionGroupSceneOf({
      workspaces: [wa],
      sessions: snapshot([
        summary('a'),
        summary('loose'),
        summary('hidden', { blank: true }),
        summary('archived'),
        summary('sub', { origin: 'subagent' }),
      ]),
      archivedIds: new Set(['archived']),
    });

    expect(scene.ungroupedIds).toEqual(['loose', 'hidden', 'archived', 'sub']);
    expect(scene.ungroupedWorkspace.workspaceId).toBe(UNGROUPED_GROUP_ID);
    expect(scene.ungroupedWorkspace.sessionIds).toEqual(scene.ungroupedIds);
    expect(scene.hasUngrouped).toBe(true);
    expect(scene.listWorkspaces).toEqual([wa, scene.ungroupedWorkspace]);
    expect(scene.currentIsUngrouped).toBe(false);
    expect(scene.displayUngrouped).toBe(false);
  });

  it('★ 当前会话未分组且有可见未分组会话时，左栏跟到未分组；组里没有可见会话就不跟', () => {
    const wa = workspace('wa', ['a']);
    const active = sessionGroupSceneOf({
      workspaces: [wa],
      sessions: snapshot([summary('a'), summary('loose', { retainedBy: { mainView: 1 } })]),
      archivedIds: new Set(),
    });
    const onlyArchived = sessionGroupSceneOf({
      workspaces: [wa],
      sessions: snapshot([
        summary('a'),
        summary('loose', { retainedBy: { mainView: 1 }, cwd: '/w/wa/loose' }),
      ]),
      archivedIds: new Set(['loose']),
    });

    expect(active.currentIsUngrouped).toBe(true);
    expect(active.displayUngrouped).toBe(true);
    expect(onlyArchived.currentIsUngrouped).toBe(true);
    expect(onlyArchived.hasUngrouped).toBe(false);
    expect(onlyArchived.displayUngrouped).toBe(false);
  });

  it('★ 所有会话都有工作区认领时，不合成未分组', () => {
    const wa = workspace('wa', ['a']);
    const scene = sessionGroupSceneOf({
      workspaces: [wa],
      sessions: snapshot([summary('a')]),
      archivedIds: new Set(),
    });

    expect(scene.ungroupedIds).toEqual([]);
    expect(scene.hasUngrouped).toBe(false);
    expect(scene.listWorkspaces).toEqual([wa]);
  });
});

describe('sessionGroupOf', () => {
  it('★ 当前行属于工作区、未分组或没有当前行三种结论', () => {
    const wa = workspace('wa', ['a']);

    expect(sessionGroupOf([wa], 'a')).toEqual({ kind: 'workspace', workspace: wa });
    expect(sessionGroupOf([wa], 'loose')).toEqual({ kind: 'ungrouped', workspace: null });
    expect(sessionGroupOf([wa], undefined)).toEqual({ kind: 'none', workspace: null });
  });
});

describe('sessionGroupRootOf', () => {
  it('★ 工作区分组沿工作区的目录根；未分组沿当前会话 cwd，命中已登记文件夹取文件夹否则取 cwd', () => {
    const wa = workspace('wa', ['sa']);
    const wb = workspace('wb', ['sb']);
    const sessions = snapshot([
      summary('sa'),
      summary('sb', { cwd: '/w/wb/extra/src' }),
      summary('loose', { cwd: '/w/wb/extra/src' }),
      summary('outside', { cwd: '/elsewhere/work' }),
    ]);
    const root = (sessionId: string | null, group: Parameters<typeof sessionGroupRootOf>[0]['group']) =>
      sessionGroupRootOf({ workspaces: [wa, wb], sessions, environments, sessionId, group });

    expect(root('sa', { kind: 'workspace', workspace: wa })).toBe('/w/wa');
    expect(root('sb', { kind: 'workspace', workspace: wb })).toBe('/w/wb/extra');
    expect(root('loose', { kind: 'ungrouped', workspace: null })).toBe('/w/wb/extra');
    expect(root('outside', { kind: 'ungrouped', workspace: null })).toBe('/elsewhere/work');
    expect(root(null, { kind: 'ungrouped', workspace: null })).toBeNull();
    expect(root(null, { kind: 'none', workspace: null })).toBeNull();
  });
});

describe('displayWorkspaceOf', () => {
  it('★ 有工作区分组时沿用工作区、只换有效目录根；未分组按当前会话造显示用工作区', () => {
    const wa = workspace('wa', ['a'], '/w/wa');

    expect(displayWorkspaceOf({ workspace: wa, sessionId: 'a', root: '/w/wa/sub' })).toEqual({
      ...wa,
      path: '/w/wa/sub',
    });
    expect(displayWorkspaceOf({ workspace: wa, sessionId: 'a', root: null })).toEqual(wa);
    expect(displayWorkspaceOf({ workspace: null, sessionId: 'loose', root: '/w/loose/work' })).toEqual({
      workspaceId: '',
      defaultEnvironmentId: '',
      path: '/w/loose/work',
      title: 'work',
      sessionIds: ['loose'],
      createdAt: '',
      updatedAt: '',
    });
    expect(displayWorkspaceOf({ workspace: null, sessionId: 'loose', root: null })).toBeNull();
    expect(displayWorkspaceOf({ workspace: null, sessionId: null, root: '/w/loose' })).toBeNull();
  });
});
