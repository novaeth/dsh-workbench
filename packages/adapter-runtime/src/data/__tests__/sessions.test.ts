import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionLease } from '../session-lease.js';

describe('空闲回收定时器', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('★ dispose 把长期持有的定时器清掉（可重复调用）', async () => {
    vi.useFakeTimers();
    const lease = createSessionLease({ command: 'opencli', max: 2, idleMs: 30_000 });
    expect(vi.getTimerCount()).toBe(1);
    await lease.dispose();
    expect(vi.getTimerCount()).toBe(0);
    await lease.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('不传 idleMs 仍按默认空闲阈值起定时器', async () => {
    vi.useFakeTimers();
    const lease = createSessionLease({ command: 'opencli', max: 2 });
    expect(vi.getTimerCount()).toBe(1);
    await lease.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('idleMs 为 0 就不起定时器', async () => {
    vi.useFakeTimers();
    const lease = createSessionLease({ command: 'opencli', max: 2, idleMs: 0 });
    expect(vi.getTimerCount()).toBe(0);
    await lease.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
