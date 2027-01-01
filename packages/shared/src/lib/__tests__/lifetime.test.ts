import { describe, expect, it } from 'vitest';
import { createLifetime } from '../lifetime';

describe('createLifetime', () => {
  it('startOnce 只跑一次，dispose 逆序清理且幂等', () => {
    const lifetime = createLifetime();
    const order: string[] = [];
    lifetime.onDispose(() => order.push('first'));
    lifetime.onDispose(() => order.push('second'));
    let starts = 0;
    expect(lifetime.startOnce(() => { starts += 1; })).toBe(true);
    expect(lifetime.startOnce(() => { starts += 1; })).toBe(false);
    expect(lifetime.started).toBe(true);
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

  it('latest 新票使旧票过期，invalidateLatest 与 dispose 都让当前票失效', () => {
    const lifetime = createLifetime();
    const first = lifetime.latest();
    expect(first.current()).toBe(true);
    const second = lifetime.latest();
    expect(first.current()).toBe(false);
    expect(second.current()).toBe(true);
    lifetime.invalidateLatest();
    expect(second.current()).toBe(false);
    const third = lifetime.latest();
    expect(third.current()).toBe(true);
    lifetime.dispose();
    expect(third.current()).toBe(false);
    expect(lifetime.latest().current()).toBe(false);
  });
});
