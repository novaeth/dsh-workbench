import { describe, expect, it } from 'vitest';
import { deferredOf, flushTicks, translateStubOf } from '../fixtures.js';
import { createAwaitableManualTimers } from '../timers.js';

describe('deferredOf', () => {
  it('resolve 与 reject 都落到同一个 promise', async () => {
    const resolved = deferredOf<number>();
    resolved.resolve(7);
    await expect(resolved.promise).resolves.toBe(7);
    const rejected = deferredOf();
    rejected.reject(new Error('boom'));
    await expect(rejected.promise).rejects.toThrow('boom');
  });
});

describe('translateStubOf', () => {
  it('默认查 zh，插值 {name}，缺失键回显', () => {
    const t = translateStubOf();
    expect(t('missing.key')).toBe('missing.key');
    const custom = translateStubOf({ greet: '你好 {name}', count: '共 {n} 个' });
    expect(custom('greet')).toBe('你好 {name}');
    expect(custom('greet', { name: '阿三' })).toBe('你好 阿三');
    expect(custom('count', { n: 2 })).toBe('共 2 个');
    expect(translateStubOf({ missing: 3 })('missing')).toBe('missing');
  });
});

describe('flushTicks', () => {
  it('推进微任务链', async () => {
    const order: string[] = [];
    void Promise.resolve().then(() => {
      order.push('first');
      return Promise.resolve();
    }).then(() => order.push('second'));
    await flushTicks();
    expect(order).toEqual(['first', 'second']);
    await flushTicks(1);
  });
});

describe('createAwaitableManualTimers', () => {
  it('记录延迟、异步逐个推进并保留清零接口', async () => {
    const timers = createAwaitableManualTimers();
    const order: string[] = [];
    timers.setTimeout(() => order.push('a'), 100);
    const cancelled = timers.setTimeout(() => order.push('x'), 50);
    timers.clearTimeout(cancelled);
    const interval = timers.setInterval(() => order.push('i'), 60);
    await timers.advanceAsync(160);
    expect(order).toEqual(['i', 'a', 'i']);
    expect(timers.delays()).toEqual([100, 50, 60]);
    expect(timers.now()).toBe(160);
    expect(timers.pending()).toBe(1);
    timers.clearInterval(interval);
    timers.advance(100);
    expect(timers.pending()).toBe(0);
    expect(timers.now()).toBe(260);
  });
});
