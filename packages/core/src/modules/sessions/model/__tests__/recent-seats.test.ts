import { describe, expect, it } from 'vitest';
import type {
  SessionStatus,
  SessionSummary,
  SessionsSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import {
  EMPTY_RECENT_SEATS,
  syncRecentSeats,
  type RecentSeatState,
  type RecentSeatsInput,
} from '../recent-seats';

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

function workspace(ids: readonly string[]): WorkspaceView {
  return {
    workspaceId: 'w1',
    path: '/work/w1',
    title: '甲',
    sessionIds: ids,
    createdAt: '',
    updatedAt: '',
  } as unknown as WorkspaceView;
}

function inputOf(
  rows: readonly SessionSummary[],
  ids: readonly string[],
  statusById: ReadonlyMap<string, SessionStatus> = new Map(),
): RecentSeatsInput {
  return {
    workspaces: [workspace(ids)],
    list: snapshot(rows),
    statusById,
    archivedIds: new Set(),
  };
}

function orderOf(state: RecentSeatState): readonly string[] {
  return state.order;
}

describe('syncRecentSeats 抢位顺序', () => {
  it('★ 首次按 updatedAt 铺底，活跃会话抢到最前：待处理 > 未读 > 运行中，同档 id 升序', () => {
    const rows = [
      row('idle-a', { updatedAt: 20 }),
      row('run-b', { updatedAt: 50 }),
      row('unread-c', { updatedAt: 40 }),
      row('pending-d', { updatedAt: 30 }),
      row('idle-e', { updatedAt: 10 }),
    ];
    const statusById = new Map<string, SessionStatus>([
      ['run-b', { running: true }],
      ['unread-c', { completionUnread: true }],
      ['pending-d', { pendingInteraction: { kind: 'approval' } }],
    ]);
    const state = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf(rows, ['idle-a', 'run-b', 'unread-c', 'pending-d', 'idle-e'], statusById),
    );

    expect(orderOf(state)).toEqual(['pending-d', 'unread-c', 'run-b', 'idle-a', 'idle-e']);
    expect(state.active['pending-d']).toEqual({ pending: true, unread: false, running: false });
    expect(state.active['unread-c']).toEqual({ pending: false, unread: true, running: false });
    expect(state.active['run-b']).toEqual({ pending: false, unread: false, running: true });
    expect(state.active['idle-a']).toBeUndefined();
  });

  it('★ 首次没有本地记录时按 updatedAt 降序、id 升序铺底', () => {
    const rows = [
      row('old', { updatedAt: 1 }),
      row('new', { updatedAt: 3 }),
      row('mid', { updatedAt: 2 }),
    ];
    const state = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf(rows, ['old', 'new', 'mid']));

    expect(orderOf(state)).toEqual(['new', 'mid', 'old']);
  });

  it('★ 未读出现时抢位；读掉不降位；手工标未读也算出现', () => {
    const rows = [row('a'), row('b'), row('c')];
    const ids = ['a', 'b', 'c'];
    const base = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf(rows, ids));
    const unread = syncRecentSeats(
      base,
      inputOf(rows, ids, new Map([['c', { completionUnread: true }]])),
    );
    expect(orderOf(unread)).toEqual(['c', 'a', 'b']);

    const read = syncRecentSeats(unread, inputOf(rows, ids));
    expect(orderOf(read)).toEqual(['c', 'a', 'b']);
    expect(read.active).toEqual({});
  });

  it('★ 待处理出现抢位；后来新消息可超过它；处理完保留当前位置；处理恢复运行不重复抢位', () => {
    const rows = [row('a'), row('b'), row('c')];
    const ids = ['a', 'b', 'c'];
    const base = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf(rows, ids));
    const pending = syncRecentSeats(
      base,
      inputOf(rows, ids, new Map([['a', { pendingInteraction: { kind: 'plan-review' } }]])),
    );
    expect(orderOf(pending)).toEqual(['a', 'b', 'c']);

    const unread = syncRecentSeats(
      pending,
      inputOf(
        rows,
        ids,
        new Map<string, SessionStatus>([
          ['a', { pendingInteraction: { kind: 'plan-review' } }],
          ['b', { completionUnread: true }],
        ]),
      ),
    );
    expect(orderOf(unread)).toEqual(['b', 'a', 'c']);

    const handled = syncRecentSeats(unread, inputOf(rows, ids, new Map([['b', { completionUnread: true }]])));
    expect(orderOf(handled)).toEqual(['b', 'a', 'c']);

    const two = [row('a'), row('b')];
    const twoIds = ['a', 'b'];
    const before = syncRecentSeats(
      syncRecentSeats(EMPTY_RECENT_SEATS, inputOf(two, twoIds)),
      inputOf(two, twoIds, new Map([['a', { pendingInteraction: { kind: 'approval' } }]])),
    );
    const resumed = syncRecentSeats(
      before,
      inputOf(
        two,
        twoIds,
        new Map<string, SessionStatus>([['a', { pendingInteraction: undefined, running: true }]]),
      ),
    );
    expect(orderOf(resumed)).toEqual(['a', 'b']);
    expect(resumed.active['a']).toEqual({ pending: false, unread: false, running: true });
  });

  it('★ 新一轮运行开始抢位，运行结束不降位；运行中的子代理也算运行中', () => {
    const rows = [row('a'), row('b')];
    const ids = ['a', 'b'];
    const base = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf(rows, ids));
    const running = syncRecentSeats(
      base,
      inputOf(rows, ids, new Map([['b', { running: true }]])),
    );
    expect(orderOf(running)).toEqual(['b', 'a']);
    const stopped = syncRecentSeats(running, inputOf(rows, ids));
    expect(orderOf(stopped)).toEqual(['b', 'a']);

    const parent = row('parent');
    const idle = row('idle');
    const child = row('child', { origin: 'subagent' });
    const list = {
      byId: { parent, idle, child },
      projectionsBySession: { parent: { values: { subagentCatalog: [{ id: 'child' }] } } },
    } as unknown as SessionsSnapshot;
    const withSubagent = {
      workspaces: [workspace(['idle', 'parent'])],
      list,
      statusById: new Map<string, SessionStatus>([['child', { running: true }]]),
      archivedIds: new Set<string>(),
    };
    const seeded = syncRecentSeats(EMPTY_RECENT_SEATS, {
      ...withSubagent,
      statusById: new Map(),
    });
    expect(orderOf(seeded)).toEqual(['idle', 'parent']);
    const bumped = syncRecentSeats(seeded, withSubagent);
    expect(orderOf(bumped)).toEqual(['parent', 'idle']);
    expect(bumped.active['parent']).toEqual({ pending: false, unread: false, running: true });
  });

  it('★ 同一批事件按待处理 > 未读 > 运行中、同档 id 升序排在新事件块里', () => {
    const rows = [row('a'), row('b'), row('c'), row('d'), row('e')];
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const base = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf(rows, ids));
    const next = syncRecentSeats(
      base,
      inputOf(
        rows,
        ids,
        new Map<string, SessionStatus>([
          ['a', { running: true }],
          ['b', { completionUnread: true }],
          ['c', { pendingInteraction: { kind: 'question' } }],
          ['d', { running: true }],
        ]),
      ),
    );

    expect(orderOf(next)).toEqual(['c', 'b', 'a', 'd', 'e']);
  });

  it('★ 新会话：首次出现就活跃的抢到前面，其余排到末尾', () => {
    const base = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf([row('a')], ['a']));
    const next = syncRecentSeats(
      base,
      inputOf(
        [row('a'), row('new-idle'), row('new-run')],
        ['a', 'new-idle', 'new-run'],
        new Map([['new-run', { running: true }]]),
      ),
    );

    expect(orderOf(next)).toEqual(['new-run', 'a', 'new-idle']);
  });

  it('★ 成员离开后从座位与活动记录里清掉；无变化时返回同一对象', () => {
    const rows = [row('a'), row('b'), row('c')];
    const base = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf(rows, ['a', 'b', 'c'], new Map([['b', { completionUnread: true }]])),
    );
    const shrunk = syncRecentSeats(base, inputOf([row('a'), row('c')], ['a', 'c']));
    expect(orderOf(shrunk)).toEqual(['b', 'a', 'c'].filter((id) => id !== 'b'));
    expect(shrunk.active['b']).toBeUndefined();
    expect(syncRecentSeats(shrunk, inputOf([row('a'), row('c')], ['a', 'c']))).toBe(shrunk);
  });

  it('★ 未知待处理类型不算待处理；长任务状态不进入抢位输入', () => {
    const rows = [row('a'), row('b')];
    const state = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf(
        rows,
        ['a', 'b'],
        new Map([['a', { pendingInteraction: { kind: 'long-task' } }]]),
      ),
    );

    expect(orderOf(state)).toEqual(['a', 'b']);
    expect(state.active).toEqual({});
  });

  it('★ 已有本地顺序后只改 updatedAt 不重排，也不产生新状态', () => {
    const base = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf([row('a', { updatedAt: 1 }), row('b', { updatedAt: 2 })], ['a', 'b']),
    );
    expect(orderOf(base)).toEqual(['b', 'a']);
    const next = syncRecentSeats(
      base,
      inputOf([row('a', { updatedAt: 999 }), row('b', { updatedAt: 1 })], ['a', 'b']),
    );

    expect(next).toBe(base);
    expect(orderOf(next)).toEqual(['b', 'a']);
  });
});
