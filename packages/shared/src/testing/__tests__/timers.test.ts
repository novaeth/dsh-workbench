import { describe, expect, it } from 'vitest';
import { createManualTimers } from '../timers.js';

describe('createManualTimers', () => {
  it('★ 周期定时器触发后仍可用原句柄清掉', () => {
    const timers = createManualTimers();
    let hits = 0;
    const handle = timers.setInterval(() => {
      hits += 1;
    }, 1000);
    timers.advance(1000);
    expect(hits).toBe(1);
    timers.clearInterval(handle);
    expect(timers.pending()).toBe(0);
    timers.advance(5000);
    expect(hits).toBe(1);
  });

  it('周期任务重排后仍排在已在同刻的一次性任务之后', () => {
    const timers = createManualTimers();
    const order: string[] = [];
    timers.setInterval(() => order.push('interval'), 1000);
    timers.setTimeout(() => order.push('timeout'), 2000);
    timers.advance(2000);
    expect(order).toEqual(['interval', 'timeout', 'interval']);
  });
});
