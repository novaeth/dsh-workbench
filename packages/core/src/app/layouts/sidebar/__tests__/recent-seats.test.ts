import { describe, expect, it, vi } from 'vitest';
import type { SessionStatus, SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { STORAGE_KEY_RECENT_SEATS } from '@dsh-workbench/shared';
import {
  createRecentSeatsStore,
  parseRecentSeatState,
} from '../recent/recent-seats';
import { EMPTY_RECENT_SEATS } from '@/modules/sessions';

function row(id: string): SessionSummary {
  return {
    id,
    displayTitle: id,
    blank: false,
    running: false,
    updatedAt: 1,
    retainedBy: {},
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
) {
  return { workspaces: [workspace(ids)], list: snapshot(rows), statusById, archivedIds: new Set<string>() };
}

function storage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  let writes = 0;
  const persistence = {
    read: (key: string): string | null => map.get(key) ?? null,
    write: (key: string, value: string | null): void => {
      writes += 1;
      if (value === null) map.delete(key);
      else map.set(key, value);
    },
  };
  return { map, writes: () => writes, persistence };
}

describe('最近分组的抢位顺序持久化', () => {
  it('★ 读不懂、旧值或缺字段时回落空状态；顺序去重、活动位不合法条目丢掉', () => {
    expect(parseRecentSeatState(null)).toBe(EMPTY_RECENT_SEATS);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseRecentSeatState('not json')).toBe(EMPTY_RECENT_SEATS);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    expect(parseRecentSeatState('null')).toBe(EMPTY_RECENT_SEATS);
    const parsed = parseRecentSeatState(
      JSON.stringify({
        order: ['a', 'a', 3, 'b'],
        active: {
          a: { pending: true, unread: false, running: false },
          b: { pending: 'yes' },
          c: null,
        },
      }),
    );
    expect(parsed.order).toEqual(['a', 'b']);
    expect(parsed.active).toEqual({ a: { pending: true, unread: false, running: false } });
  });

  it('★ 同步后把座位与活动位写进 localStorage；没变化不重复写也不通知', () => {
    const { map, writes, persistence } = storage();
    const store = createRecentSeatsStore(persistence);
    let notified = 0;
    store.subscribe(() => {
      notified += 1;
    });
    const rows = [row('a'), row('b')];
    store.sync(inputOf(rows, ['a', 'b'], new Map([['b', { completionUnread: true }]])));
    expect(store.getSnapshot().order).toEqual(['b', 'a']);
    expect(JSON.parse(map.get(STORAGE_KEY_RECENT_SEATS) ?? '{}')).toEqual(store.getSnapshot());
    expect(writes()).toBe(1);
    expect(notified).toBe(1);

    store.sync(inputOf([row('a'), row('b')], ['a', 'b'], new Map([['b', { completionUnread: true }]])));
    expect(writes()).toBe(1);
    expect(notified).toBe(1);
  });

  it('★ 刷新后恢复座位：已记录的活动位不重复抢位，关闭期间新出现的未读才抢位', () => {
    const rows = [row('a'), row('b'), row('c')];
    const ids = ['a', 'b', 'c'];
    const { map, persistence } = storage();
    const first = createRecentSeatsStore(persistence);
    first.sync(inputOf(rows, ids));
    first.sync(inputOf(rows, ids, new Map([['c', { completionUnread: true }]])));
    expect(first.getSnapshot().order).toEqual(['c', 'a', 'b']);

    const second = createRecentSeatsStore(persistence);
    expect(second.getSnapshot()).toEqual(first.getSnapshot());
    second.sync(
      inputOf(
        rows,
        ids,
        new Map<string, SessionStatus>([
          ['b', { completionUnread: true }],
          ['c', { completionUnread: true }],
        ]),
      ),
    );
    expect(second.getSnapshot().order).toEqual(['b', 'c', 'a']);
    expect(JSON.parse(map.get(STORAGE_KEY_RECENT_SEATS) ?? '{}').order).toEqual(['b', 'c', 'a']);
  });

  it('★ 刷新时关闭期间已处理掉的待处理不恢复，旧座位保持；新出现的待处理会抢位', () => {
    const rows = [row('a'), row('b')];
    const ids = ['a', 'b'];
    const { persistence } = storage();
    const first = createRecentSeatsStore(persistence);
    first.sync(inputOf(rows, ids, new Map([['a', { pendingInteraction: { kind: 'approval' } }]])));
    expect(first.getSnapshot().order).toEqual(['a', 'b']);

    const second = createRecentSeatsStore(persistence);
    second.sync(inputOf(rows, ids, new Map([['b', { pendingInteraction: { kind: 'question' } }]])));
    expect(second.getSnapshot().order).toEqual(['b', 'a']);
    expect(second.getSnapshot().active['a']).toBeUndefined();
  });
});
