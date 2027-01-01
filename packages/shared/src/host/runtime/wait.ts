import { systemTimers } from '../../lib/timers.js';
export interface WaitOptions {
  readonly signal?: AbortSignal | undefined;
}

export interface PollUntilOptions {
  readonly waitMs: number;
  readonly pollMs: number;
  readonly now?: (() => number) | undefined;
  readonly sleep?: ((ms: number) => void | Promise<void>) | undefined;
  readonly signal?: AbortSignal | undefined;
}

export function sleep(ms: number, options: WaitOptions = {}): Promise<void> {
  const signal = options.signal;
  if (ms <= 0 || signal?.aborted === true) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      systemTimers.clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = systemTimers.setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

export async function pollUntil(
  check: () => boolean | Promise<boolean>,
  options: PollUntilOptions,
): Promise<'met' | 'timeout'> {
  const clock = options.now ?? Date.now;
  const wait = options.sleep ?? sleep;
  const deadline = clock() + Math.max(0, options.waitMs);
  for (;;) {
    if (await check()) return 'met';
    if (options.signal?.aborted === true || clock() >= deadline) return 'timeout';
    await wait(Math.min(Math.max(0, options.pollMs), Math.max(0, deadline - clock())));
  }
}
