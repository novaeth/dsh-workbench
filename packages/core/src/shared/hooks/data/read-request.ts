import { browserTimers, type TimerFns } from '@/kernel/client/store-kit';
import { messageOf, writeFailureOf } from '@dsh-workbench/shared';
import type { ApiError, ApiResponse } from '@dsh-workbench/shared';
import { createLatestTickets } from './latest-ticket';

export type ReadOutcome<T> =
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'error'; readonly error: ApiError }
  | { readonly kind: 'empty' }
  | { readonly kind: 'aborted'; readonly timedOut: boolean; readonly message: string };

export type ReadClock = TimerFns;

export interface LatestReadOptions {
  readonly timeoutMs?: number | undefined;
  readonly clock?: ReadClock | undefined;
}

export interface LatestRead<T> {
  readonly busy: boolean;
  run(read: (signal: AbortSignal) => Promise<ApiResponse<T> | undefined>): Promise<ReadOutcome<T>>;
  cancel(): void;
}

function errorWithDiagOf(failure: ReturnType<typeof writeFailureOf>): ApiError {
  if (failure === undefined) return { code: 'failed', message: '' };
  const corrId = failure.diag?.corrId;
  return corrId === undefined ? failure.error : { ...failure.error, diag: { corrId } };
}

export function createLatestRead<T>(options: LatestReadOptions = {}): LatestRead<T> {
  const clock: ReadClock = options.clock ?? browserTimers;
  let controller: AbortController | null = null;
  let timeout: unknown | null = null;
  const tickets = createLatestTickets();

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
      const id = tickets.open();
      const current = new AbortController();
      controller = current;
      if (options.timeoutMs !== undefined) {
        timeout = clock.setTimeout(() => current.abort(), options.timeoutMs);
      }
      try {
        const response = await read(current.signal);
        if (!id.current()) return { kind: 'aborted', timedOut: false, message: '' };
        if (response === undefined) return { kind: 'empty' };
        if (response.ok) return { kind: 'ok', value: response as unknown as T };
        const failure = writeFailureOf(response);
        return { kind: 'error', error: errorWithDiagOf(failure) };
      } catch (error) {
        const message = messageOf(error);
        if (!id.current()) return { kind: 'aborted', timedOut: false, message };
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
      tickets.invalidate();
      abortCurrent();
    },
  };
}
