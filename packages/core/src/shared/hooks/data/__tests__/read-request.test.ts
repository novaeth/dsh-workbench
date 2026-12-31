import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import { createLatestRead } from '../read-request';

interface Payload {
  readonly value: string;
}

function ok(value: string): ApiResponse<Payload> {
  return { ok: true, value };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createLatestRead', () => {
  it('★ 一次成功读把 payload 交回调用方', async () => {
    const read = createLatestRead<Payload>();

    expect(await read.run(async () => ok('a'))).toEqual({ kind: 'ok', value: ok('a') });
    expect(read.busy).toBe(false);
  });

  it('★ 失败响应原样带回错误', async () => {
    const read = createLatestRead<Payload>();
    const error = { code: 'network' as const, message: 'boom' };

    expect(await read.run(async () => ({ ok: false as const, error }))).toEqual({ kind: 'error', error });
  });

  it('★ 读回调交回 undefined 记为 empty，不碰错误分支', async () => {
    const read = createLatestRead<Payload>();

    expect(await read.run(async () => undefined)).toEqual({ kind: 'empty' });
    expect(read.busy).toBe(false);
  });

  it('★ 抛错归为 network', async () => {
    const read = createLatestRead<Payload>();

    expect(
      await read.run(async () => {
        throw new Error('down');
      }),
    ).toEqual({ kind: 'error', error: { code: 'network', message: 'down' } });
  });

  it('★ 超时中止在飞读，结算为 timedOut 并带原文', async () => {
    vi.useFakeTimers();
    const read = createLatestRead<Payload>({ timeoutMs: 100 });
    let signal!: AbortSignal;
    const pending = read.run(
      (one) =>
        new Promise((_, reject) => {
          signal = one;
          one.addEventListener('abort', () => reject(new Error('The operation was aborted')));
        }),
    );

    await vi.advanceTimersByTimeAsync(100);

    expect(signal.aborted).toBe(true);
    expect(await pending).toEqual({
      kind: 'aborted',
      timedOut: true,
      message: 'The operation was aborted',
    });
    expect(read.busy).toBe(false);
  });

  it('★ 正常落地后清掉超时计时器，不误伤下一次读', async () => {
    vi.useFakeTimers();
    const read = createLatestRead<Payload>({ timeoutMs: 100 });
    const seen: { signal: AbortSignal | null } = { signal: null };

    expect(await read.run(async () => ok('a'))).toEqual({ kind: 'ok', value: ok('a') });
    await vi.advanceTimersByTimeAsync(1_000);
    const second = read.run((signal) => {
      seen.signal = signal;
      return new Promise((resolve) => setTimeout(() => resolve(ok('b')), 50));
    });
    await vi.advanceTimersByTimeAsync(50);

    expect(seen.signal?.aborted).toBe(false);
    expect(await second).toEqual({ kind: 'ok', value: ok('b') });
  });

  it('★ 新读开始就中止旧读，旧读晚回来算 aborted', async () => {
    const read = createLatestRead<Payload>();
    let firstSignal!: AbortSignal;
    const first = read.run(
      (signal) =>
        new Promise((_, reject) => {
          firstSignal = signal;
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const second = read.run(async () => ok('new'));

    expect(firstSignal.aborted).toBe(true);
    expect(await first).toEqual({ kind: 'aborted', timedOut: false, message: 'aborted' });
    expect(await second).toEqual({ kind: 'ok', value: ok('new') });
  });

  it('★ 取消在飞读后它晚回来也不发布', async () => {
    const read = createLatestRead<Payload>();
    let resolve!: (value: ApiResponse<Payload>) => void;
    const pending = read.run(
      () =>
        new Promise<ApiResponse<Payload>>((done) => {
          resolve = done;
        }),
    );

    read.cancel();
    resolve(ok('late'));

    expect(await pending).toEqual({ kind: 'aborted', timedOut: false, message: '' });
    expect(read.busy).toBe(false);
  });

  it('★ 计时走注入的 clock：到点就超时，并在结算后清掉计时器', async () => {
    const timers: Array<{ readonly run: () => void; readonly ms: number }> = [];
    let cleared = 0;
    const read = createLatestRead<Payload>({
      timeoutMs: 50,
      clock: {
        setTimeout: (run, ms) => {
          timers.push({ run, ms });
          return timers.length;
        },
        clearTimeout: () => {
          cleared += 1;
        },
      },
    });
    const pending = read.run(
      (signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('The operation was aborted')));
        }),
    );

    expect(timers.map((timer) => timer.ms)).toEqual([50]);
    timers[0]?.run();

    expect(await pending).toEqual({ kind: 'aborted', timedOut: true, message: 'The operation was aborted' });
    expect(cleared).toBeGreaterThan(0);
  });
});
