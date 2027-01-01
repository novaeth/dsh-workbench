import { describe, expect, it } from 'vitest';
import {
  armTimer,
  bindIntents,
  cancelTimer,
  createLifetime,
  createListeners,
  createSharedStore,
  createSnapshotChannel,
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
describe('createSnapshotChannel', () => {
  it('首次读取即快照；值没变不通知，变了才通知新快照', () => {
    let state = { count: 1, tags: ['a'] };
    const channel = createSnapshotChannel(() => ({ count: state.count, tags: state.tags }));
    const seen: { count: number; tags: string[] }[] = [];
    channel.subscribe(() => seen.push(channel.snapshot()));

    expect(channel.snapshot()).toEqual({ count: 1, tags: ['a'] });
    state = { count: 1, tags: ['a'] };
    channel.publish();
    expect(seen).toEqual([]);

    state = { count: 2, tags: ['a'] };
    channel.publish();
    expect(seen).toEqual([{ count: 2, tags: ['a'] }]);

    channel.publish();
    expect(seen).toHaveLength(1);
  });

  it('自定义比较器随快照形状传入；clear 退订全部监听', () => {
    let state = { nested: { value: 1 } };
    const channel = createSnapshotChannel(() => state, (left, right) => left.nested.value === right.nested.value);
    let hits = 0;
    channel.subscribe(() => { hits += 1; });

    state = { nested: { value: 1 } };
    channel.publish();
    expect(hits).toBe(0);

    state = { nested: { value: 2 } };
    channel.publish();
    expect(hits).toBe(1);

    channel.clear();
    state = { nested: { value: 3 } };
    channel.publish();
    expect(hits).toBe(1);
    expect(channel.snapshot().nested.value).toBe(3);
  });
});

describe('createSharedStore', () => {
  it('第一个订阅者启动、最后一个退订停止并把值归位', () => {
    let starts = 0;
    let stops = 0;
    const store = createSharedStore({
      initial: 1,
      start: () => {
        starts += 1;
      },
      stop: () => {
        stops += 1;
      },
    });
    const offA = store.subscribe(() => {});
    const offB = store.subscribe(() => {});
    expect(starts).toBe(1);
    expect(stops).toBe(0);
    store.set(2);
    expect(store.get()).toBe(2);
    offA();
    expect(stops).toBe(0);
    offB();
    expect(stops).toBe(1);
    expect(store.get()).toBe(1);
    offB();
    expect(stops).toBe(1);
  });

  it('start 抛错时撤销这次订阅，下一次订阅还能再启动', () => {
    let fail = true;
    let starts = 0;
    let stops = 0;
    const store = createSharedStore({
      initial: 0,
      start: () => {
        starts += 1;
        if (fail) throw new Error('boom');
      },
      stop: () => {
        stops += 1;
      },
    });
    expect(() => store.subscribe(() => {})).toThrow('boom');
    expect(starts).toBe(1);
    expect(stops).toBe(0);
    fail = false;
    const off = store.subscribe(() => {});
    expect(starts).toBe(2);
    off();
    expect(stops).toBe(1);
  });

  it('set 按 Object.is 去重；变了才通知', () => {
    const initial = { n: 1 };
    const store = createSharedStore({ initial, start: () => {}, stop: () => {} });
    const seen: number[] = [];
    const off = store.subscribe(() => seen.push(store.get().n));
    store.set(initial);
    expect(seen).toEqual([]);
    store.set({ n: 2 });
    expect(seen).toEqual([2]);
    expect(store.get()).toEqual({ n: 2 });
    off();
  });

  it('reset 停掉在跑的订阅、清监听并把值归位', () => {
    let starts = 0;
    let stops = 0;
    const initial = { n: 1 };
    const store = createSharedStore({
      initial,
      start: () => {
        starts += 1;
      },
      stop: () => {
        stops += 1;
      },
    });
    let hits = 0;
    const off = store.subscribe(() => {
      hits += 1;
    });
    store.set({ n: 2 });
    expect(hits).toBe(1);
    store.reset();
    expect(starts).toBe(1);
    expect(stops).toBe(1);
    expect(store.get()).toBe(initial);
    store.set({ n: 3 });
    expect(hits).toBe(1);
    off();
    expect(stops).toBe(1);
  });
});

describe('createLifetime', () => {
  it('startOnce 只跑一次，dispose 逆序清理且幂等', () => {
    const lifetime = createLifetime();
    const order: string[] = [];
    lifetime.onDispose(() => order.push('first'));
    lifetime.onDispose(() => order.push('second'));
    let starts = 0;
    expect(lifetime.startOnce(() => { starts += 1; })).toBe(true);
    expect(lifetime.startOnce(() => { starts += 1; })).toBe(false);
    lifetime.dispose();
    lifetime.dispose();
    expect(starts).toBe(1);
    expect(order).toEqual(['second', 'first']);
    expect(lifetime.disposed).toBe(true);
    expect(lifetime.startOnce(() => { starts += 1; })).toBe(false);
    expect(starts).toBe(1);
  });

  it('dispose 后登记清理立即执行，注销回调可移除登记项', () => {
    const lifetime = createLifetime();
    const order: string[] = [];
    const off = lifetime.onDispose(() => order.push('kept'));
    lifetime.onDispose(() => order.push('removed'));
    off();
    lifetime.dispose();
    expect(order).toEqual(['removed']);
    lifetime.onDispose(() => order.push('now'));
    expect(order).toEqual(['removed', 'now']);
  });
});
