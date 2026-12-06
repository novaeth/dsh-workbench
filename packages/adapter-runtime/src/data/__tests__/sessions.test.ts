import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionKeeper } from '../sessions';

describe('空闲回收定时器', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('★ dispose 把长期持有的定时器清掉（可重复调用）', () => {
    vi.useFakeTimers();
    const keeper = createSessionKeeper({ command: 'opencli', max: 2, idleMs: 30_000 });
    expect(vi.getTimerCount()).toBe(1);
    keeper.dispose();
    expect(vi.getTimerCount()).toBe(0);
    keeper.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('没有 idleMs 就不起定时器', () => {
    vi.useFakeTimers();
    const keeper = createSessionKeeper({ command: 'opencli', max: 2 });
    expect(vi.getTimerCount()).toBe(0);
    keeper.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
