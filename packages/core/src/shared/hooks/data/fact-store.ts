import { createRetrySchedule } from './retry-schedule';

export interface FactBackedStore<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): T;
  refresh(): Promise<void>;
}

export interface FactBackedStoreRetry {
  readonly maxAttempts: number;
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
  const listeners = new Set<() => void>();
  let running = false;
  let stopFact: (() => void) | null = null;
  const retry = options.retry;
  const schedule =
    retry === undefined
      ? null
      : createRetrySchedule(
          Array.from({ length: Math.max(0, retry.maxAttempts - 1) }, () => retry.retryMs),
          () => {
            if (running) void run();
          },
        );
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const run = async (): Promise<void> => {
    schedule?.clear();
    const outcome = await options.refresh();
    if (!running) return;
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
    schedule?.reset();
    stopFact?.();
    stopFact = null;
    options.onStop?.();
  };
  return {
    notify,
    store: {
      subscribe(listener) {
        listeners.add(listener);
        start();
        return () => {
          listeners.delete(listener);
          if (listeners.size === 0) stop();
        };
      },
      getSnapshot: options.getSnapshot,
      refresh: () => run(),
    },
  };
}
