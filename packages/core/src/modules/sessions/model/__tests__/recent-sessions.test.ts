import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  RECENT_REVEAL_ALL,
  nextRecentReveal,
  recentSessions,
  recentSessionsWindow,
} from '../recent-sessions';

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

    expect(result.map((entry) => entry.row.id)).toEqual(['alpha', 'gamma', 'beta']);
    expect(result.map((entry) => entry.workspace)).toEqual(['工作台', '工坊', '工作台']);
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

    expect(result.map((entry) => entry.row.id)).toEqual(['dup']);
    expect(result[0]?.workspace).toBe('甲');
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

    expect(result.map((entry) => entry.row.id)).toEqual(['a', 'b', 'c']);
  });

  it('★ 没成员就返回空；标题为空时工作区名回落到路径（与现有跨工作区搜索同一口径）', () => {
    const list = snapshot([row('solo', { updatedAt: 1 })]);
    const workspaces = [workspace('w1', '', ['solo'])];

    expect(recentSessions({ workspaces: [], list, archivedIds: new Set() })).toEqual([]);
    expect(recentSessions({ workspaces, list, archivedIds: new Set() })[0]?.workspace).toBe(workspaces[0]?.path);
  });
});

describe('recentSessionsWindow / nextRecentReveal', () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({
    row: row(`s${7 - index}`, { updatedAt: 7 - index }),
    workspaceId: 'w1',
    workspace: '甲',
  }));

  it('★ 默认按配置的条数露出，隐藏数按总数算；成长期按配置的步长叠加，剩余不超过步长时一次全开', () => {
    const first = recentSessionsWindow(rows, 3, null);
    expect(first.visible.map((entry) => entry.row.id)).toEqual(['s7', 's6', 's5']);
    expect(first.hiddenCount).toBe(5);
    expect(first.hasOverflow).toBe(true);
    expect(first.expandedAll).toBe(false);
    expect(nextRecentReveal(rows, 3, null)).toBe(6);

    const second = recentSessionsWindow(rows, 3, 6);
    expect(second.visible).toHaveLength(6);
    expect(second.hiddenCount).toBe(2);
    expect(second.expandedAll).toBe(false);
    expect(nextRecentReveal(rows, 3, 6)).toBe(RECENT_REVEAL_ALL);

    const all = recentSessionsWindow(rows, 3, RECENT_REVEAL_ALL);
    expect(all.visible).toHaveLength(8);
    expect(all.hiddenCount).toBe(0);
    expect(all.expandedAll).toBe(true);
  });

  it('★ 步长跟着配置走：默认 3 时每点一次多 3 条', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      row: row(`r${index}`),
      workspaceId: 'w1',
      workspace: '甲',
    }));
    expect(nextRecentReveal(twenty, 3, null)).toBe(6);
    expect(nextRecentReveal(twenty, 3, 6)).toBe(9);
    expect(nextRecentReveal(twenty, 5, null)).toBe(10);
    expect(nextRecentReveal(twenty, 5, 10)).toBe(15);
    expect(nextRecentReveal(twenty, 5, 15)).toBe(RECENT_REVEAL_ALL);
    expect(nextRecentReveal(twenty, 5, 20)).toBe(RECENT_REVEAL_ALL);
  });

  it('★ 成员缩到可见数以内时仍能认出“已全部露出”（按钮还能收起回默认条数）', () => {
    const shrunk = rows.slice(0, 4);
    const stillAll = recentSessionsWindow(shrunk, 3, 6);
    expect(stillAll.visible).toHaveLength(4);
    expect(stillAll.hiddenCount).toBe(0);
    expect(stillAll.expandedAll).toBe(true);
    expect(nextRecentReveal(shrunk, 3, 6)).toBe(RECENT_REVEAL_ALL);

    const collapsed = recentSessionsWindow(shrunk, 3, null);
    expect(collapsed.visible).toHaveLength(3);
    expect(collapsed.hiddenCount).toBe(1);
    expect(collapsed.expandedAll).toBe(false);
  });

  it('★ 成员不超过默认条数时不算溢出，没有展开按钮也不滚动', () => {
    const two = rows.slice(0, 2);
    const window = recentSessionsWindow(two, 3, null);
    expect(window.visible).toHaveLength(2);
    expect(window.hiddenCount).toBe(0);
    expect(window.hasOverflow).toBe(false);
    expect(window.expandedAll).toBe(false);
  });
});
