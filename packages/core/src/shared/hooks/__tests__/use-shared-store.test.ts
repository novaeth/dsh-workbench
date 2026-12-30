import { beforeEach, describe, expect, it, vi } from 'vitest';

const cells = vi.hoisted(() => ({
  cursor: 0,
  refs: [] as Array<{ current: unknown }>,
  snapshot: null as null | (() => unknown),
  subscribed: 0,
}));

vi.mock('react', () => ({
  useRef: (initial: unknown) => {
    const at = cells.cursor;
    cells.cursor += 1;
    if (cells.refs[at] === undefined) cells.refs[at] = { current: initial };
    return cells.refs[at];
  },
  useSyncExternalStore: (
    subscribe: (listener: () => void) => () => void,
    getSnapshot: () => unknown,
  ) => {
    cells.subscribed += 1;
    subscribe(() => {});
    cells.snapshot = getSnapshot;
    return getSnapshot();
  },
}));

import { createSharedStore, type SharedStore } from '@/kernel/client/store-kit';
import { useSharedSelector, useSharedValue } from '../runtime/use-shared-store';

interface Pair {
  readonly left: number;
  readonly right: number;
}

function pairStore(): SharedStore<Pair> {
  const store = createSharedStore({ initial: { left: 1, right: 1 }, start: () => {}, stop: () => {} });
  store.subscribe(() => {});
  return store;
}

beforeEach(() => {
  cells.cursor = 0;
  cells.refs = [];
  cells.snapshot = null;
  cells.subscribed = 0;
});

describe('共享 store 的 React 读口', () => {
  it('useSharedValue 返回整份快照', () => {
    const store = createSharedStore({ initial: 1, start: () => {}, stop: () => {} });
    expect(useSharedValue(store)).toBe(1);
    store.set(2);
    expect(useSharedValue(store)).toBe(2);
  });

  it('useSharedSelector 只挑一项：别的字段变了但挑出的值没变就不换引用', () => {
    const store = pairStore();
    const pickLeft = (value: Pair): number => value.left;
    expect(useSharedSelector(store, pickLeft)).toBe(1);

    store.set({ left: 1, right: 2 });
    expect(cells.snapshot?.()).toBe(1);

    store.set({ left: 2, right: 2 });
    expect(cells.snapshot?.()).toBe(2);
  });

  it('useSharedSelector 支持自定义判等：挑出的新对象与旧值等价时沿用旧引用', () => {
    const store = pairStore();
    const pickBoth = (value: Pair): Pair => ({ left: value.left, right: value.right });
    const samePair = (a: Pair, b: Pair): boolean => a.left === b.left && a.right === b.right;
    cells.cursor = 0;
    const first = useSharedSelector(store, pickBoth, samePair);

    store.set({ left: 1, right: 1 });
    expect(cells.snapshot?.()).toBe(first);

    store.set({ left: 1, right: 2 });
    expect(cells.snapshot?.()).not.toBe(first);
  });
});
