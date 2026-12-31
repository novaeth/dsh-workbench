import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFactBackedStore } from '../fact-store';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('事实驱动 store 的重试', () => {
  it('refresh 返回 false 就按策略退避重试，成功归零，超过上限停手', async () => {
    const results = [false, false, false, true];
    let calls = 0;
    const { store } = createFactBackedStore({
      subscribeFact: () => () => undefined,
      refresh: async () => {
        calls += 1;
        return results.shift() ?? true;
      },
      getSnapshot: () => null,
      retry: { maxAttempts: 3, retryMs: 2000 },
    });
    const off = store.subscribe(() => undefined);
    await Promise.resolve();
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(3);
    off();
  });

  it('不给上限时按间隔一直重试，退订即停', async () => {
    let calls = 0;
    const { store } = createFactBackedStore({
      subscribeFact: () => () => undefined,
      refresh: async () => {
        calls += 1;
        return false;
      },
      getSnapshot: () => null,
      retry: { retryMs: 1500 },
    });
    const off = store.subscribe(() => undefined);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(4500);
    expect(calls).toBe(4);
    off();
    await vi.advanceTimersByTimeAsync(6000);
    expect(calls).toBe(4);
  });

  it('成功清掉失败计数；之后失败可重新用满预算', async () => {
    const results = [false, true, false, false];
    let calls = 0;
    const { store } = createFactBackedStore({
      subscribeFact: () => () => undefined,
      refresh: async () => {
        calls += 1;
        return results.shift() ?? true;
      },
      getSnapshot: () => null,
      retry: { maxAttempts: 2, retryMs: 1000 },
    });
    const off = store.subscribe(() => undefined);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(2);
    store.refresh();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(4);
    off();
  });

  it('refresh 返回 undefined 不算失败，不排重试；取消订阅清定时器', async () => {
    let calls = 0;
    const { store } = createFactBackedStore({
      subscribeFact: () => () => undefined,
      refresh: async () => {
        calls += 1;
      },
      getSnapshot: () => null,
      retry: { maxAttempts: 3, retryMs: 1000 },
    });
    const off = store.subscribe(() => undefined);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toBe(1);
    off();
    const second = createFactBackedStore({
      subscribeFact: () => () => undefined,
      refresh: async () => false,
      getSnapshot: () => null,
      retry: { maxAttempts: 3, retryMs: 1000 },
    });
    const stop = second.store.subscribe(() => undefined);
    await Promise.resolve();
    stop();
    await vi.advanceTimersByTimeAsync(10_000);
  });
});
