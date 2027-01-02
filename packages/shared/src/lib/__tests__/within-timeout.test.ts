import { describe, expect, it } from 'vitest';
import { createManualTimers } from '../../testing/timers.js';
import { withinTimeout } from '../timers.js';

describe('withinTimeout', () => {
  it('按时完成返回结果并清掉 timer', async () => {
    const timers = createManualTimers();
    const result = await withinTimeout(Promise.resolve(7), 100, { timers });
    expect(result).toBe(7);
    expect(timers.pending()).toBe(0);
    await expect(withinTimeout(42, 100, { timers })).resolves.toBe(42);
  });

  it('到点返回 null、触发 onTimeout 并清掉 timer', async () => {
    const timers = createManualTimers();
    let aborted = 0;
    const pending = withinTimeout(new Promise<number>(() => undefined), 100, {
      timers,
      onTimeout: () => {
        aborted += 1;
      },
    });
    timers.advance(99);
    expect(aborted).toBe(0);
    timers.advance(1);
    await expect(pending).resolves.toBeNull();
    expect(aborted).toBe(1);
    expect(timers.pending()).toBe(0);
  });

  it('异常原样穿透并清掉 timer', async () => {
    const timers = createManualTimers();
    await expect(withinTimeout(Promise.reject(new Error('boom')), 100, { timers })).rejects.toThrow('boom');
    expect(timers.pending()).toBe(0);
  });
});
