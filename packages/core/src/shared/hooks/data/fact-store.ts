import { createLifetime } from '@dsh-workbench/shared';
import { createRetrySchedule } from './retry-schedule';
import { createListeners } from '@/kernel/client/store-kit';

export interface FactBackedStore<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): T;
  refresh(): Promise<void>;
}

export interface FactBackedStoreRetry {
  readonly maxAttempts?: number | undefined;
  readonly retryMs: number;
}

export interface FactBackedStoreOptions<T> {
  readonly subscribeFact: (listener: () => void) => () => void;
  readonly refresh: () => Promise<boolean | void> | boolean | void;
  readonly getSnapshot: () => T;
  readonly retry?: FactBackedStoreRetry | undefined;
  readonly onStart?: (() => void) | undefined;
  readonly onStop?: (() => void) | undefined;
}

export interface FactBackedStoreHandle<T> {
  readonly store: FactBackedStore<T>;
  notify(): void;
}

export function createFactBackedStore<T>(options: FactBackedStoreOptions<T>): FactBackedStoreHandle<T> {
  const listeners = createListeners();
  let watchers = 0;
  let running = false;
  let stopFact: (() => void) | null = null;
  const runs = createLifetime();
  const retry = options.retry;
  const schedule =
    retry === undefined
      ? null
      : createRetrySchedule(
          retry.maxAttempts === undefined
            ? [retry.retryMs]
            : Array.from({ length: Math.max(0, retry.maxAttempts - 1) }, () => retry.retryMs),
          () => {
            if (running) void run();
          },
          { repeat: retry.maxAttempts === undefined },
        );
  const notify = (): void => {
    listeners.notify();
  };
  const run = async (): Promise<void> => {
    schedule?.clear();
    const ticket = runs.latest();
    const outcome = await options.refresh();
    if (!running || !ticket.current()) return;
    if (outcome === false) {
      schedule?.schedule();
      return;
    }
    if (outcome === true) schedule?.reset();
  };
  const start = (): void => {
    if (running) return;
    running = true;
    schedule?.reset();
    options.onStart?.();
    stopFact = options.subscribeFact(() => {
      void run();
    });
    void run();
  };
  const stop = (): void => {
    if (!running) return;
    running = false;
    runs.invalidateLatest();
    schedule?.reset();
    stopFact?.();
    stopFact = null;
    options.onStop?.();
  };
  return {
    notify,
    store: {
      subscribe(listener) {
        watchers += 1;
        const stopListening = listeners.subscribe(listener);
        start();
        let open = true;
        return () => {
          if (!open) return;
          open = false;
          stopListening();
          watchers -= 1;
          if (watchers === 0) stop();
        };
      },
      getSnapshot: options.getSnapshot,
      refresh: () => run(),
    },
  };
}
