import { describe, expect, it } from 'vitest';
import { createManualTimers } from '@dsh-workbench/shared/testing';
import { createRetrySchedule } from '../retry-schedule';

describe('共享重试排程', () => {
  it('按延迟表逐次重试，表用完就不再排', () => {
    const timers = createManualTimers();
    const hits: number[] = [];
    const schedule = createRetrySchedule([2000, 5000], () => hits.push(timers.now()), { timers });
    schedule.schedule();
    schedule.schedule();
    timers.advance(2000);
    expect(hits).toHaveLength(1);
    schedule.schedule();
    timers.advance(4999);
    expect(hits).toHaveLength(1);
    timers.advance(1);
    expect(hits).toHaveLength(2);
    schedule.schedule();
    timers.advance(60_000);
    expect(hits).toHaveLength(2);
  });

  it('clear 取消当前定时器但保留已用次数；reset 回到第一次', () => {
    const timers = createManualTimers();
    const hits: number[] = [];
    const schedule = createRetrySchedule([1000, 2000], () => hits.push(timers.now()), { timers });
    schedule.schedule();
    schedule.clear();
    timers.advance(5000);
    expect(hits).toHaveLength(0);
    schedule.schedule();
    timers.advance(1000);
    expect(hits).toHaveLength(1);
    schedule.reset();
    schedule.schedule();
    timers.advance(1000);
    expect(hits).toHaveLength(2);
  });
});
