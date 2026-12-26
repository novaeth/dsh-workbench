import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { recentSessions } from '../recent-sessions';
import { UNGROUPED_GROUP_ID } from '../session-groups';

function row(id: string, patch: Partial<SessionSummary> = {}): SessionSummary {
  return { id, displayTitle: id, blank: false, running: false, updatedAt: 1, retainedBy: {}, ...patch };
}

function snapshot(rows: readonly SessionSummary[]): SessionsSnapshot {
  const byId: Record<string, SessionSummary> = {};
  for (const item of rows) byId[item.id] = item;
  return { byId, projectionsBySession: {} } as unknown as SessionsSnapshot;
}

function workspace(id: string, sessionIds: readonly string[]): WorkspaceView {
  return {
    workspaceId: id,
    path: `/work/${id}`,
    title: id,
    sessionIds: [...sessionIds],
    createdAt: '',
    updatedAt: '',
  } as unknown as WorkspaceView;
}

describe('recentSessions 按宿主快照投影', () => {
  it('★ 已加载：只渲染宿主顺序里带元数据的成员，engaged 的空白会话也算，order 外的会话不补回', () => {
    const list = snapshot([
      row('blank', { blank: true, running: true, updatedAt: 50 }),
      row('known', { updatedAt: 10 }),
      row('orphan', { updatedAt: 90 }),
    ]);
    const workspaces = [workspace('w1', ['blank', 'known', 'orphan'])];

    const result = recentSessions({
      workspaces,
      list,
      archivedIds: new Set(),
      orderIds: ['blank', 'missing', 'known', 'blank'],
      rows: {
        blank: { workspaceId: 'w1', workspace: 'w1' },
        known: { workspaceId: 'w1', workspace: 'w1' },
        orphan: { workspaceId: 'w1', workspace: 'w1' },
      },
      orderLoaded: true,
    });

    expect(result.map((entry) => entry.row.id)).toEqual(['blank', 'known']);
  });

  it('★ 已加载且宿主顺序为空：不显示任何成员，即使本地有候选', () => {
    const list = snapshot([row('known')]);
    const workspaces = [workspace('w1', ['known'])];

    expect(
      recentSessions({ workspaces, list, archivedIds: new Set(), orderIds: [], rows: {}, orderLoaded: true }),
    ).toEqual([]);
  });

  it('★ 已加载：宿主接纳的归档行与宿主给的未分组成员不再被本地列表过滤', () => {
    const list = snapshot([row('archived'), row('loose')]);
    const result = recentSessions({
      workspaces: [workspace('w1', ['archived'])],
      list,
      archivedIds: new Set(['archived']),
      orderIds: ['archived', 'loose'],
      rows: {
        archived: { workspaceId: 'w1', workspace: '甲' },
        loose: { workspaceId: null, workspace: '' },
      },
      orderLoaded: true,
    });

    expect(result.map((entry) => entry.row.id)).toEqual(['archived', 'loose']);
    expect(result[0]).toMatchObject({ workspaceId: 'w1', workspace: '甲' });
    expect(result[1]).toMatchObject({ workspaceId: UNGROUPED_GROUP_ID, workspace: '', ungrouped: true });
  });

  it('★ 已加载：宿主顺序里缺元数据或本地缺摘要的行都跳过', () => {
    const list = snapshot([row('known')]);
    const result = recentSessions({
      workspaces: [workspace('w1', ['known'])],
      list,
      archivedIds: new Set(),
      orderIds: ['known', 'missing'],
      rows: { known: { workspaceId: 'w1', workspace: '甲' } },
      orderLoaded: true,
    });

    expect(result.map((entry) => entry.row.id)).toEqual(['known']);
  });
});
