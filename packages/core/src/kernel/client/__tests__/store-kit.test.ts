import { describe, expect, it } from 'vitest';
import {
  armTimer,
  bindIntents,
  cancelTimer,
  createListeners,
  createStore,
  createTimerSlot,
  sameFields,
  sameItems,
  sameNullable,
  sameRecord,
} from '../store-kit';

describe('createListeners', () => {
  it('订阅、退订与按订阅顺序通知', () => {
    const listeners = createListeners();
    const calls: string[] = [];
    const offA = listeners.subscribe(() => calls.push('a'));
    listeners.subscribe(() => calls.push('b'));
    listeners.notify();
    expect(calls).toEqual(['a', 'b']);
    offA();
    listeners.notify();
    expect(calls).toEqual(['a', 'b', 'b']);
  });

  it('通知期间退订不影响当轮，新订阅从下一轮开始', () => {
    const listeners = createListeners();
    const calls: string[] = [];
    const offA = listeners.subscribe(() => calls.push('a'));
    listeners.subscribe(() => {
      calls.push('b');
      offA();
      listeners.subscribe(() => calls.push('late'));
    });
    listeners.notify();
    expect(calls).toEqual(['a', 'b']);
    listeners.notify();
    expect(calls).toEqual(['a', 'b', 'b', 'late']);
  });

  it('clear 清空全部订阅', () => {
    const listeners = createListeners();
    let count = 0;
    listeners.subscribe(() => { count += 1; });
    listeners.clear();
    listeners.notify();
    expect(count).toBe(0);
  });
});

describe('createStore', () => {
  it('same 判等时不通知，快照换成新值', () => {
    const store = createStore({ value: 1 }, (left, right) => left.value === right.value);
    const snapshots: unknown[] = [];
    store.subscribe(() => snapshots.push(store.snapshot()));
    const same = { value: 1 };
    store.set(same);
    expect(store.snapshot().value).toBe(1);
    expect(snapshots).toEqual([]);
    store.set({ value: 2 });
    expect(snapshots).toEqual([{ value: 2 }]);
  });

  it('默认按 Object.is 判等', () => {
    const store = createStore(1);
    let count = 0;
    store.subscribe(() => { count += 1; });
    store.set(1);
    store.set(2);
    expect(count).toBe(1);
    expect(store.snapshot()).toBe(2);
  });
});

describe('timer slot', () => {
  it('arm 之后 active，cancel 才 clear，触发后复位', () => {
    const slot = createTimerSlot();
    const scheduled: { run: () => void; ms: number }[] = [];
    const cleared: unknown[] = [];
    let fired = 0;
    armTimer(slot, (run, ms) => { scheduled.push({ run, ms }); return 'handle'; }, 50, () => { fired += 1; });
    expect(slot.active).toBe(true);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]?.ms).toBe(50);
    cancelTimer(slot, (handle) => cleared.push(handle));
    expect(slot.active).toBe(false);
    expect(cleared).toEqual(['handle']);
    cancelTimer(slot, (handle) => cleared.push(handle));
    expect(cleared).toEqual(['handle']);
    armTimer(slot, (run, ms) => { scheduled.push({ run, ms }); return 'handle2'; }, 10, () => { fired += 1; });
    scheduled[1]?.run();
    expect(slot.active).toBe(false);
    expect(fired).toBe(1);
  });
});

describe('快照比较', () => {
  it('sameItems / sameRecord / sameNullable', () => {
    expect(sameItems([1, 2], [1, 2])).toBe(true);
    expect(sameItems([1], [1, 2])).toBe(false);
    expect(sameRecord({ a: 1 }, { a: 1 })).toBe(true);
    expect(sameRecord({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameNullable(null, null, () => false)).toBe(true);
    expect(sameNullable({ a: 1 }, null, () => true)).toBe(false);
    expect(sameNullable({ a: 1 }, { a: 1 }, (left, right) => left.a === right.a)).toBe(true);
  });

  it('sameFields 默认逐字段与数组比较，比较器优先', () => {
    const left = { a: [1], b: 2 };
    const right = { a: [1], b: 2 };
    expect(sameFields(left, right)).toBe(true);
    expect(sameFields(left, { a: [1], b: 3 })).toBe(false);
    expect(sameFields({ a: { x: 1 } }, { a: { x: 1 } }, { a: (l, r) => l.x === r.x })).toBe(true);
  });
});

describe('bindIntents', () => {
  it('把意图方法绑到快照上，方法身份不变', () => {
    const run = () => 'ran';
    const bound = bindIntents({ value: 1 }, { run, other: 2 }, ['run']);
    expect(bound.value).toBe(1);
    expect(bound.run).toBe(run);
    expect(bound).not.toHaveProperty('other');
  });
});