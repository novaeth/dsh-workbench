import { systemTimers, type TimerFns } from '../../lib/timers.js';

export interface WaitOptions {
  readonly signal?: AbortSignal | undefined;
  readonly timers?: TimerFns | undefined;
}

export interface PollUntilOptions {
  readonly waitMs: number;
  readonly pollMs: number;
  readonly now?: (() => number) | undefined;
  readonly sleep?: ((ms: number) => void | Promise<void>) | undefined;
  readonly timers?: TimerFns | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface Deadline {
  readonly expired: () => boolean;
  readonly remainingMs: () => number;
}

export function deadlineOf(waitMs: number, now: () => number = Date.now): Deadline {
  const deadline = now() + Math.max(0, waitMs);
  return {
    expired: () => now() >= deadline,
    remainingMs: () => Math.max(0, deadline - now()),
  };
}

export function sleep(ms: number, options: WaitOptions = {}): Promise<void> {
  const signal = options.signal;
  const timers = options.timers ?? systemTimers;
  if (ms <= 0 || signal?.aborted === true) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      timers.clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = timers.setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

function sleepOf(ms: number, options: PollUntilOptions): void | Promise<void> {
  if (options.sleep !== undefined) return options.sleep(ms);
  return sleep(ms, {
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
  });
}

export async function pollUntil(
  check: () => boolean | Promise<boolean>,
  options: PollUntilOptions,
): Promise<'met' | 'timeout'> {
  const clock = options.now ?? Date.now;
  const deadline = deadlineOf(options.waitMs, clock);
  for (;;) {
    if (await check()) return 'met';
    if (options.signal?.aborted === true || deadline.expired()) return 'timeout';
    await sleepOf(Math.min(Math.max(0, options.pollMs), deadline.remainingMs()), options);
  }
}
