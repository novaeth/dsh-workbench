import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRetrySchedule } from '../retry-schedule';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('共享重试排程', () => {
  it('按延迟表逐次重试，表用完就不再排', async () => {
    const hits: number[] = [];
    const schedule = createRetrySchedule([2000, 5000], () => hits.push(Date.now()));
    schedule.schedule();
    schedule.schedule();
    await vi.advanceTimersByTimeAsync(2000);
    expect(hits).toHaveLength(1);
    schedule.schedule();
    await vi.advanceTimersByTimeAsync(4999);
    expect(hits).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(hits).toHaveLength(2);
    schedule.schedule();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hits).toHaveLength(2);
  });

  it('clear 取消当前定时器但保留已用次数；reset 回到第一次', async () => {
    const hits: number[] = [];
    const schedule = createRetrySchedule([1000, 2000], () => hits.push(Date.now()));
    schedule.schedule();
    schedule.clear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(hits).toHaveLength(0);
    schedule.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(hits).toHaveLength(1);
    schedule.reset();
    schedule.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(hits).toHaveLength(2);
  });
});
