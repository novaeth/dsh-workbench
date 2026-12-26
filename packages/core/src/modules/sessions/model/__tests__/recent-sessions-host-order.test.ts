import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { recentSessions } from '../recent-sessions';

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
  it('★ 已加载：只渲染宿主顺序里的成员，engaged 的空白会话也算，order 外的会话不补回', () => {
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
      orderLoaded: true,
    });

    expect(result.map((entry) => entry.row.id)).toEqual(['blank', 'known']);
  });

  it('★ 已加载且宿主顺序为空：不显示任何成员，即使本地有候选', () => {
    const list = snapshot([row('known')]);
    const workspaces = [workspace('w1', ['known'])];

    expect(
      recentSessions({ workspaces, list, archivedIds: new Set(), orderIds: [], orderLoaded: true }),
    ).toEqual([]);
  });
});
