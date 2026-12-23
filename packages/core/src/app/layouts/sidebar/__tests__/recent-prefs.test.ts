import { describe, expect, it } from 'vitest';
import { STORAGE_KEY_RECENT_COLLAPSED, STORAGE_KEY_RECENT_LIMIT } from '@dsh-workbench/shared';
import {
  RECENT_LIMIT_DEFAULT,
  RECENT_LIMIT_MAX,
  RECENT_LIMIT_MIN,
  clampRecentLimit,
  createRecentPrefsStore,
  recentLimitOf,
} from '../recent/recent-prefs';

function storage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const persistence = {
    read: (key: string): string | null => map.get(key) ?? null,
    write: (key: string, value: string | null): void => {
      if (value === null) map.delete(key);
      else map.set(key, value);
    },
  };
  return { map, persistence };
}

describe('最近分组的界面偏好', () => {
  it('★ 没存过时默认 3 条、默认展开', () => {
    const { persistence } = storage();
    const store = createRecentPrefsStore(persistence);
    expect(RECENT_LIMIT_DEFAULT).toBe(3);
    expect(store.getSnapshot()).toEqual({ limit: 3, collapsed: false });
  });

  it('★ 条数只接受 1–20 的整数，越界或读不懂的值回落默认 3', () => {
    expect(RECENT_LIMIT_MIN).toBe(1);
    expect(RECENT_LIMIT_MAX).toBe(20);
    expect(recentLimitOf('8')).toBe(8);
    expect(recentLimitOf(' 12 ')).toBe(12);
    expect(recentLimitOf(null)).toBe(3);
    expect(recentLimitOf('')).toBe(3);
    expect(recentLimitOf('0')).toBe(3);
    expect(recentLimitOf('21')).toBe(3);
    expect(recentLimitOf('2.5')).toBe(3);
    expect(recentLimitOf('abc')).toBe(3);
    expect(clampRecentLimit(0)).toBe(1);
    expect(clampRecentLimit(99)).toBe(20);
    expect(clampRecentLimit(2.6)).toBe(3);
    expect(clampRecentLimit(Number.NaN)).toBe(3);
  });

  it('★ 存过的条数和折叠状态会在下次启动读回来', () => {
    const { persistence } = storage({
      [STORAGE_KEY_RECENT_LIMIT]: '7',
      [STORAGE_KEY_RECENT_COLLAPSED]: '1',
    });
    expect(createRecentPrefsStore(persistence).getSnapshot()).toEqual({ limit: 7, collapsed: true });
  });

  it('★ 改条数/收起源头会写 localStorage 并通知订阅者；没变化不重复写', () => {
    const { map, persistence } = storage();
    const store = createRecentPrefsStore(persistence);
    let notified = 0;
    const unsubscribe = store.subscribe(() => {
      notified += 1;
    });

    store.setLimit(6);
    expect(meta(store).limit).toBe(6);
    expect(map.get(STORAGE_KEY_RECENT_LIMIT)).toBe('6');
    store.setLimit(6);
    expect(notified).toBe(1);

    store.setLimit(99);
    expect(meta(store).limit).toBe(20);
    expect(map.get(STORAGE_KEY_RECENT_LIMIT)).toBe('20');

    store.setCollapsed(true);
    expect(meta(store).collapsed).toBe(true);
    expect(map.get(STORAGE_KEY_RECENT_COLLAPSED)).toBe('1');

    store.setCollapsed(false);
    expect(meta(store).collapsed).toBe(false);
    expect(map.has(STORAGE_KEY_RECENT_COLLAPSED)).toBe(false);

    unsubscribe();
    store.setLimit(4);
    expect(notified).toBe(4);
  });
});

function meta(store: ReturnType<typeof createRecentPrefsStore>) {
  return store.getSnapshot();
}
