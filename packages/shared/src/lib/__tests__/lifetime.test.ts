import { describe, expect, it } from 'vitest';
import { abortErrorOf, createLatestTicketSequence, createLifetime, onceOf } from '../lifetime';

describe('abortErrorOf', () => {
  it('构造 AbortError 并沿用调用方文案', () => {
    const error = abortErrorOf('流程已停止');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AbortError');
    expect(error.message).toBe('流程已停止');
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

describe('createLatestTicketSequence', () => {
  it('新票作废旧票，invalidate 与 reset 让序号归零', () => {
    const tickets = createLatestTicketSequence();
    const first = tickets.latest();
    const second = tickets.latest();
    expect(first.current()).toBe(false);
    expect(second.current()).toBe(true);
    expect([first.id, second.id]).toEqual([1, 2]);
    expect(tickets.currentId()).toBe(2);
    tickets.invalidate();
    expect(second.current()).toBe(false);
    expect(tickets.currentId()).toBe(2);
    tickets.reset();
    expect(tickets.currentId()).toBe(0);
    expect(tickets.latest().id).toBe(1);
  });
});

describe('onceOf', () => {
  it('run 只执行一次，close 封口后不再执行', () => {
    const once = onceOf();
    let calls = 0;
    expect(once.done).toBe(false);
    expect(once.run(() => { calls += 1; })).toBe(true);
    expect(once.run(() => { calls += 1; })).toBe(false);
    expect(once.done).toBe(true);
    expect(calls).toBe(1);

    const sealed = onceOf();
    sealed.close();
    expect(sealed.done).toBe(true);
    expect(sealed.run(() => { calls += 1; })).toBe(false);
    expect(calls).toBe(1);
  });
});
