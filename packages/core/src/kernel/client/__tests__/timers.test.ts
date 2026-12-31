import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserTimers } from '../store-kit';

afterEach(() => {
  vi.useRealTimers();
});

describe('browserTimers：唯一浏览器计时器适配器', () => {
  it('★ setTimeout / clearTimeout / setInterval / clearInterval / now 都接到全局', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T00:00:00.000Z'));
    expect(browserTimers.now()).toBe(Date.parse('2026-12-31T00:00:00.000Z'));
    const ran: string[] = [];
    const cancelled = browserTimers.setTimeout(() => ran.push('取消'), 10);
    browserTimers.clearTimeout(cancelled);
    browserTimers.setTimeout(() => ran.push('到点'), 10);
    vi.advanceTimersByTime(10);
    expect(ran).toEqual(['到点']);
    let ticks = 0;
    const interval = browserTimers.setInterval(() => {
      ticks += 1;
    }, 5);
    vi.advanceTimersByTime(15);
    browserTimers.clearInterval(interval);
    vi.advanceTimersByTime(15);
    expect(ticks).toBe(3);
  });
});
