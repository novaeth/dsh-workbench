import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  RECENT_REVEAL_ALL,
  nextRecentReveal,
  recentSessions,
  recentSessionsWindow,
} from '../recent-sessions';
import { UNGROUPED_GROUP_ID } from '../workspace-sessions';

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
  it('★ 按抢位顺序返回；不在顺序里的候选按 updatedAt 降序、id 升序兜底；当前工作区与工坊工作区都算', () => {
    const list = snapshot([
      row('alpha', { updatedAt: 10 }),
      row('beta', { updatedAt: 30 }),
      row('gamma', { updatedAt: 20 }),
    ]);
    const workspaces = [
      workspace('w1', '工作台', ['alpha', 'beta']),
      workspace('w2', '工坊', ['gamma']),
    ];

    const result = recentSessions({
      workspaces,
      list,
      archivedIds,
      orderIds: ['gamma', 'alpha'],
      orderLoaded: false,
    });

    expect(result.map((entry) => entry.row.id)).toEqual(['gamma', 'alpha', 'beta']);
    expect(result.map((entry) => entry.workspace)).toEqual(['工坊', '工作台', '工作台']);
  });

  it('★ 没有抢位顺序时按 updatedAt 降序、id 升序铺底', () => {
    const list = snapshot([
      row('alpha', { updatedAt: 10 }),
      row('beta', { updatedAt: 30 }),
      row('gamma', { updatedAt: 20 }),
      row('delta', { updatedAt: 30 }),
    ]);
    const workspaces = [
      workspace('w1', '甲', ['alpha', 'beta', 'delta']),
      workspace('w2', '乙', ['gamma']),
    ];

    const result = recentSessions({ workspaces, list, archivedIds: new Set(), orderIds: [], orderLoaded: false });

    expect(result.map((entry) => entry.row.id)).toEqual(['beta', 'delta', 'gamma', 'alpha']);
  });

  it('★ 归档、子代理、空白、快照里不存在的会话都不进来；同一会话在两个工作区只出现一次', () => {
    const list = snapshot([
      row('archived'),
      row('child', { origin: 'subagent' }),
      row('blank', { blank: true }),
      row('dup'),
    ]);
    const workspaces = [
      workspace('w1', '甲', ['archived', 'child', 'blank', 'dup', 'missing']),
      workspace('w2', '乙', ['dup']),
    ];

    const result = recentSessions({ workspaces, list, archivedIds, orderIds: [], orderLoaded: false });

    expect(result.map((entry) => entry.row.id)).toEqual(['dup']);
    expect(result[0]?.workspace).toBe('甲');
  });

  it('★ 顺序里的未知、重复、归档 id 被忽略；兜底项不重复', () => {
    const list = snapshot([row('archived'), row('dup'), row('other')]);
    const workspaces = [
      workspace('w1', '甲', ['archived', 'dup', 'other']),
      workspace('w2', '乙', ['dup']),
    ];
    const result = recentSessions({
      workspaces,
      list,
      archivedIds,
      orderIds: ['missing', 'dup', 'archived', 'dup'],
      orderLoaded: false,
    });

    expect(result.map((entry) => entry.row.id)).toEqual(['dup', 'other']);
  });

  it('★ 没成员就返回空；标题为空时工作区名回落到路径（与现有跨工作区搜索同一口径）', () => {
    const list = snapshot([row('solo', { updatedAt: 1 })]);
    const workspaces = [workspace('w1', '', ['solo'])];

    expect(
      recentSessions({ workspaces: [], list: snapshot([]), archivedIds: new Set(), orderIds: [], orderLoaded: false }),
    ).toEqual([]);
    expect(
      recentSessions({ workspaces, list, archivedIds: new Set(), orderIds: [], orderLoaded: false })[0]?.workspace,
    ).toBe(workspaces[0]?.path);
  });

  it('★ 未挂工作区的会话也算最近成员并标记未分组；归档、子代理与空白不算', () => {
    const list = snapshot([
      row('orphan', { updatedAt: 5 }),
      row('archived-orphan'),
      row('child', { origin: 'subagent' }),
      row('blank', { blank: true }),
      row('in-workspace', { updatedAt: 9 }),
    ]);
    const workspaces = [workspace('w1', '甲', ['in-workspace'])];

    const result = recentSessions({
      workspaces,
      list,
      archivedIds: new Set(['archived-orphan']),
      orderIds: [],
      orderLoaded: false,
    });

    expect(result.map((entry) => entry.row.id)).toEqual(['in-workspace', 'orphan']);
    expect(result[0]?.ungrouped).toBeUndefined();
    expect(result[1]).toMatchObject({ ungrouped: true, workspace: '', workspaceId: UNGROUPED_GROUP_ID });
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

  it('★ 窗口只由配置条数与展开数决定：当前选中不撑开可见条数', () => {
    const one = recentSessionsWindow(rows, 1, null);
    expect(one.visible.map((entry) => entry.row.id)).toEqual(['s7']);
    expect(one.hiddenCount).toBe(7);
    const four = recentSessionsWindow(rows, 3, 4);
    expect(four.visible).toHaveLength(4);
    expect(four.hiddenCount).toBe(4);
    expect(four.expandedAll).toBe(false);
    expect(nextRecentReveal(rows, 3, 4)).toBe(7);
  });
});
