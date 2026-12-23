import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { RECENT_SESSION_LIMIT, recentSessions } from '../recent-sessions';

function row(id: string, patch: Partial<SessionSummary> = {}): SessionSummary {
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
  for (const item of rows) byId[item.id] = item;
  return { byId, projectionsBySession: {} } as unknown as SessionsSnapshot;
}

function workspace(id: string, title: string, sessionIds: string[]): WorkspaceView {
  return {
    workspaceId: id,
    path: `/work/${id}`,
    title,
    sessionIds,
    createdAt: '',
    updatedAt: '',
  } as unknown as WorkspaceView;
}

const archivedIds = new Set(['archived']);

describe('recentSessions', () => {
  it('★ 跨所有工作区按会话活跃时间倒序合并；当前工作区与工坊工作区都算', () => {
    const list = snapshot([
      row('alpha', { updatedAt: 30 }),
      row('beta', { updatedAt: 10 }),
      row('gamma', { updatedAt: 20 }),
    ]);
    const workspaces = [
      workspace('w1', '工作台', ['alpha', 'beta']),
      workspace('w2', '工坊', ['gamma']),
    ];

    const result = recentSessions({ workspaces, list, archivedIds });

    expect(result.rows.map((entry) => entry.row.id)).toEqual(['alpha', 'gamma', 'beta']);
    expect(result.rows.map((entry) => entry.workspace)).toEqual(['工作台', '工坊', '工作台']);
  });

  it('★ 归档、子代理、空白、快照里不存在的会话都不进来；同一会话在两个工作区只出现一次', () => {
    const list = snapshot([
      row('archived'),
      row('child', { origin: 'subagent' }),
      row('blank', { blank: true }),
      row('dup', { updatedAt: 2 }),
    ]);
    const workspaces = [
      workspace('w1', '甲', ['archived', 'child', 'blank', 'dup', 'missing']),
      workspace('w2', '乙', ['dup']),
    ];

    const result = recentSessions({ workspaces, list, archivedIds });

    expect(result.rows.map((entry) => entry.row.id)).toEqual(['dup']);
    expect(result.rows[0]?.workspace).toBe('甲');
  });

  it('★ 同值按 id 升序；运行中或未读不参与排序（只有更新时间和 id 说话）', () => {
    const list = snapshot([
      row('b', { updatedAt: 10, running: true }),
      row('a', { updatedAt: 10, running: false }),
      row('c', { updatedAt: 5, running: true }),
    ]);
    const result = recentSessions({
      workspaces: [workspace('w1', '甲', ['b', 'a', 'c'])],
      list,
      archivedIds: new Set(),
    });

    expect(result.rows.map((entry) => entry.row.id)).toEqual(['a', 'b', 'c']);
  });

  it('★ 默认只露前 5 条，隐藏数按总数算；传更多可见数就多露，全露时隐藏数为 0', () => {
    const rows = Array.from({ length: 8 }, (_, index) => row(`s${index}`, { updatedAt: index }));
    const list = snapshot(rows);
    const workspaces = [workspace('w1', '甲', rows.map((item) => item.id))];

    const first = recentSessions({ workspaces, list, archivedIds: new Set() });
    expect(RECENT_SESSION_LIMIT).toBe(5);
    expect(first.visible.map((entry) => entry.row.id)).toEqual(['s7', 's6', 's5', 's4', 's3']);
    expect(first.rows).toHaveLength(8);
    expect(first.hiddenCount).toBe(3);

    const all = recentSessions({ workspaces, list, archivedIds: new Set(), visibleCount: 8 });
    expect(all.visible).toHaveLength(8);
    expect(all.hiddenCount).toBe(0);
  });

  it('★ 没成员就返回空，可见数也不会超过成员数', () => {
    const list = snapshot([row('one', { updatedAt: 3 }), row('two', { updatedAt: 2 })]);
    const workspaces = [workspace('w1', '甲', ['one', 'two'])];

    expect(recentSessions({ workspaces: [], list, archivedIds: new Set() })).toEqual({
      rows: [],
      visible: [],
      hiddenCount: 0,
    });

    const all = recentSessions({ workspaces, list, archivedIds: new Set(), visibleCount: 99 });
    expect(all.visible).toHaveLength(2);
    expect(all.hiddenCount).toBe(0);
  });

  it('★ 标题为空时工作区名回落到路径（与现有跨工作区搜索同一口径）', () => {
    const list = snapshot([row('solo', { updatedAt: 1 })]);
    const workspaces = [workspace('w1', '', ['solo'])];

    const result = recentSessions({ workspaces, list, archivedIds: new Set() });

    expect(result.rows[0]?.workspace).toBe('/work/w1');
  });
});
