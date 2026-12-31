import { messageOf } from '@dsh-workbench/shared';
import type { ApiError, ApiResponse } from '@dsh-workbench/shared';

export type ReadOutcome<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'error'; readonly error: ApiError }
  | { readonly kind: 'empty' }
  | { readonly kind: 'aborted'; readonly timedOut: boolean; readonly message: string };

export interface ReadClock {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface LatestReadOptions {
  readonly timeoutMs?: number | undefined;
  readonly clock?: ReadClock | undefined;
}

export interface LatestRead<T> {
  readonly busy: boolean;
  run(read: (signal: AbortSignal) => Promise<ApiResponse<T> | undefined>): Promise<ReadOutcome<T>>;
  cancel(): void;
}

export function createLatestRead<T>(options: LatestReadOptions = {}): LatestRead<T> {
  const clock: ReadClock = options.clock ?? {
    setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
  };
  let controller: AbortController | null = null;
  let timeout: unknown | null = null;
  let ticket = 0;

  const clearTimer = (): void => {
    if (timeout === null) return;
    clock.clearTimeout(timeout);
    timeout = null;
  };

  const abortCurrent = (): void => {
    if (controller === null) return;
    controller.abort();
    controller = null;
    clearTimer();
  };

  return {
    get busy() {
      return controller !== null;
    },
    async run(read) {
      abortCurrent();
      const id = (ticket += 1);
      const current = new AbortController();
      controller = current;
      if (options.timeoutMs !== undefined) {
        timeout = clock.setTimeout(() => current.abort(), options.timeoutMs);
      }
      try {
        const response = await read(current.signal);
        if (id !== ticket) return { kind: 'aborted', timedOut: false, message: '' };
        if (response === undefined) return { kind: 'empty' };
        if (response.ok) return { kind: 'ok', value: response as unknown as T };
        return { kind: 'error', error: response.error };
      } catch (error) {
        const message = messageOf(error);
        if (id !== ticket) return { kind: 'aborted', timedOut: false, message };
        if (current.signal.aborted) return { kind: 'aborted', timedOut: true, message };
        return { kind: 'error', error: { code: 'network', message } };
      } finally {
        if (controller === current) {
          controller = null;
          clearTimer();
        }
      }
    },
    cancel() {
      ticket += 1;
      abortCurrent();
    },
  };
}
