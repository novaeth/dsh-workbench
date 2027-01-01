import { describe, expect, it } from 'vitest';
import { deadlineOf, pollUntil, sleep } from '../wait.js';

describe('sleep', () => {
  it('★ 到时间就醒来；零和负数直接醒', async () => {
    await sleep(0);
    await sleep(-5);
    let done = false;
    await sleep(5).then(() => {
      done = true;
    });
    expect(done).toBe(true);
  });

  it('★ 信号已停立刻醒；等一半被停也醒', async () => {
    const stopped = new AbortController();
    stopped.abort();
    await sleep(50, { signal: stopped.signal });
    const controller = new AbortController();
    let resolved = false;
    const waiting = sleep(5_000, { signal: controller.signal }).then(() => {
      resolved = true;
    });
    controller.abort();
    await waiting;
    expect(resolved).toBe(true);
  });
});

describe('pollUntil', () => {
  it('★ 第一次就到算 met，不等', async () => {
    const calls: number[] = [];
    const result = await pollUntil(
      () => {
        calls.push(1);
        return true;
      },
      { waitMs: 100, pollMs: 10, sleep: () => undefined },
    );
    expect(result).toBe('met');
    expect(calls).toHaveLength(1);
  });

  it('★ 用注入的钟和等待轮询到 met，等待不超过剩余时间', async () => {
    let at = 100;
    const waits: number[] = [];
    let polls = 0;
    const result = await pollUntil(
      () => {
        polls += 1;
        return polls === 3;
      },
      {
        waitMs: 25,
        pollMs: 10,
        now: () => at,
        sleep: (ms) => {
          waits.push(ms);
          at += ms;
        },
      },
    );
    expect(result).toBe('met');
    expect(waits).toEqual([10, 10]);
  });

  it('★ 到 deadline 仍不满足算 timeout，最后一段只等剩余时间', async () => {
    let at = 100;
    const waits: number[] = [];
    const result = await pollUntil(() => false, {
      waitMs: 15,
      pollMs: 10,
      now: () => at,
      sleep: (ms) => {
        waits.push(ms);
        at += ms;
      },
    });
    expect(result).toBe('timeout');
    expect(waits).toEqual([10, 5]);
  });

  it('★ 已停止的信号不再等', async () => {
    const controller = new AbortController();
    controller.abort();
    let waited = 0;
    const result = await pollUntil(() => false, {
      waitMs: 1_000,
      pollMs: 10,
      signal: controller.signal,
      sleep: () => {
        waited += 1;
      },
    });
    expect(result).toBe('timeout');
    expect(waited).toBe(0);
  });

  it('★ 钟一上来就到 deadline 时只检查一次', async () => {
    let calls = 0;
    const result = await pollUntil(
      () => {
        calls += 1;
        return false;
      },
      { waitMs: 0, pollMs: 10, now: () => 50, sleep: () => undefined },
    );
    expect(result).toBe('timeout');
    expect(calls).toBe(1);
  });
});

describe('deadlineOf', () => {
  it('★ 按注入时钟倒计时，到点即过期', () => {
    let at = 100;
    const deadline = deadlineOf(25, () => at);
    expect(deadline.expired()).toBe(false);
    expect(deadline.remainingMs()).toBe(25);
    at = 120;
    expect(deadline.remainingMs()).toBe(5);
    at = 125;
    expect(deadline.expired()).toBe(true);
    expect(deadline.remainingMs()).toBe(0);
  });
});

describe('注入 timers：不碰全局定时器', () => {
  it('★ sleep 把等待交给注入的定时器', async () => {
    const waits: number[] = [];
    const queue: (() => void)[] = [];
    const timers = {
      setTimeout: (run: () => void, ms: number) => {
        waits.push(ms);
        queue.push(run);
        return queue.length;
      },
      clearTimeout: () => undefined,
    };
    const waiting = sleep(12, { timers });
    await Promise.resolve();
    expect(waits).toEqual([12]);
    queue.shift()?.();
    await waiting;
  });

  it('★ pollUntil 用注入的钟与定时器轮询到 met', async () => {
    let at = 0;
    let polls = 0;
    const waits: number[] = [];
    const queue: (() => void)[] = [];
    const timers = {
      setTimeout: (run: () => void, ms: number) => {
        waits.push(ms);
        at += ms;
        queue.push(run);
        return queue.length;
      },
      clearTimeout: () => undefined,
    };
    const pending = pollUntil(
      () => {
        polls += 1;
        return polls === 2;
      },
      { waitMs: 50, pollMs: 7, now: () => at, timers },
    );
    for (let index = 0; index < 5; index += 1) await Promise.resolve();
    expect(waits).toEqual([7]);
    queue.shift()?.();
    expect(await pending).toBe('met');
    expect(polls).toBe(2);
  });
});
