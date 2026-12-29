import { describe, expect, it } from 'vitest';
import {
  EMPTY_RECENT_SEATS,
  sameSeatOrder,
  syncRecentSeats,
  type RecentActivity,
  type RecentSeatCandidate,
  type RecentSeatState,
  type RecentSeatsInput,
} from '../recent-seats';

const IDLE: RecentActivity = { pending: false, unread: false, running: false };

function candidate(id: string, updatedAt = 0): RecentSeatCandidate {
  return { id, updatedAt };
}

function inputOf(
  candidates: readonly RecentSeatCandidate[],
  active: Readonly<Record<string, RecentActivity>> = {},
): RecentSeatsInput {
  return { candidates, active };
}

function only(kind: 'pending' | 'unread' | 'running'): RecentActivity {
  return { pending: kind === 'pending', unread: kind === 'unread', running: kind === 'running' };
}

function orderOf(state: RecentSeatState): readonly string[] {
  return state.order;
}

describe('最近分组的抢位状态机', () => {
  it('★ 首次按 updatedAt 降序、id 升序铺底；空输入清空', () => {
    const seeded = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf([candidate('b', 5), candidate('a', 5), candidate('c', 9), candidate('d', 2)]),
    );
    expect(orderOf(seeded)).toEqual(['c', 'a', 'b', 'd']);
    expect(seeded.active).toEqual({});
    expect(syncRecentSeats(seeded, inputOf([]))).toEqual(EMPTY_RECENT_SEATS);
  });

  it('★ 活跃会话抢到最前：待处理 > 未读 > 运行中，同档 id 升序，整块放在最前', () => {
    const seeded = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf([candidate('a', 40), candidate('b', 30), candidate('c', 20), candidate('d', 10)]),
    );
    const next = syncRecentSeats(
      seeded,
      inputOf(
        [candidate('a', 40), candidate('b', 30), candidate('c', 20), candidate('d', 10)],
        { a: only('running'), b: only('unread'), c: only('pending'), d: only('unread') },
      ),
    );
    expect(orderOf(next)).toEqual(['c', 'b', 'd', 'a']);
  });

  it('★ 处理完、读完、跑完都不降位；后续新事件才排到前面', () => {
    const seeded = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)]),
    );
    const bumped = syncRecentSeats(seeded, inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)], { c: only('unread') }));
    expect(orderOf(bumped)).toEqual(['c', 'a', 'b']);
    const settled = syncRecentSeats(bumped, inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)]));
    expect(orderOf(settled)).toEqual(['c', 'a', 'b']);
    expect(settled.active).toEqual({});
    const later = syncRecentSeats(settled, inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)], { a: only('running') }));
    expect(orderOf(later)).toEqual(['a', 'c', 'b']);
  });

  it('★ 从待处理恢复运行不重复抢位；待处理与运行同时存在时按待处理档', () => {
    const seeded = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)]),
    );
    const pending = syncRecentSeats(seeded, inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)], { a: only('pending') }));
    expect(orderOf(pending)).toEqual(['a', 'b', 'c']);
    const resumed = syncRecentSeats(pending, inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)], { a: only('running') }));
    expect(orderOf(resumed)).toEqual(['a', 'b', 'c']);
    const both = syncRecentSeats(
      seeded,
      inputOf([candidate('a', 30), candidate('b', 20), candidate('c', 10)], {
        a: { pending: true, unread: true, running: true },
      }),
    );
    expect(both.active['a']).toEqual({ pending: true, unread: true, running: true });
  });

  it('★ 只改 updatedAt 不改变抢位顺序，也不产生新状态', () => {
    const base = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf([candidate('a', 1), candidate('b', 2)]));
    const next = syncRecentSeats(base, inputOf([candidate('a', 999), candidate('b', 1)]));
    expect(next).toBe(base);
    expect(orderOf(next)).toEqual(['b', 'a']);
  });

  it('★ 新会话按 updatedAt 降序、id 升序追加；新会话首次活跃则抢位', () => {
    const base = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf([candidate('a', 10), candidate('b', 9)]));
    const appended = syncRecentSeats(
      base,
      inputOf([candidate('a', 10), candidate('b', 9), candidate('d', 20), candidate('c', 5)]),
    );
    expect(orderOf(appended)).toEqual(['a', 'b', 'd', 'c']);
    const fresh = syncRecentSeats(
      base,
      inputOf([candidate('a', 10), candidate('b', 9), candidate('c', 5)], { c: only('pending') }),
    );
    expect(orderOf(fresh)).toEqual(['c', 'a', 'b']);
  });

  it('★ 成员离开就清掉；顺序里的未知/重复 id 丢掉；重复候选取较大的 updatedAt', () => {
    const seeded = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf([candidate('a', 3), candidate('b', 2), candidate('c', 1)], { b: only('running') }));
    const pruned = syncRecentSeats(seeded, inputOf([candidate('a', 3), candidate('c', 1)]));
    expect(orderOf(pruned)).toEqual(['a', 'c']);
    expect(pruned.active).toEqual({});
    const deduped = syncRecentSeats(EMPTY_RECENT_SEATS, inputOf([candidate('a', 1), candidate('a', 9), candidate('b', 2)]));
    expect(orderOf(deduped)).toEqual(['a', 'b']);
    expect(syncRecentSeats({ order: ['ghost', 'a', 'a'], active: { ghost: only('pending') } }, inputOf([candidate('a', 1)])).order).toEqual(['a']);
  });

  it('★ 全假的活动位不写入 active；未知 id 的活动位被忽略', () => {
    const next = syncRecentSeats(
      EMPTY_RECENT_SEATS,
      inputOf([candidate('a', 1)], { a: IDLE, ghost: only('pending') }),
    );
    expect(next.active).toEqual({});
    expect(sameSeatOrder(next.order, ['a'])).toBe(true);
    expect(sameSeatOrder(next.order, ['b'])).toBe(false);
  });
});

describe('sessions barrel 只保留浏览器侧的比较规则', () => {
  it('★ 只导出比较函数，宿主抢位状态机与观察不从这里出去', async () => {
    const sessions = await import('../../index');
    expect(typeof sessions.sameSeatOrder).toBe('function');
    expect(typeof sessions.sameSeatRows).toBe('function');
    for (const name of [
      'EMPTY_RECENT_SEATS',
      'syncRecentSeats',
      'createRecentSeatStore',
      'recentSeatInput',
      'unreadSessions',
    ]) {
      expect(name in sessions, name).toBe(false);
    }
  });
});
