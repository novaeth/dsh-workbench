export interface FactBackedStore<T> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): T;
  refresh(): Promise<void>;
}

export interface FactBackedStoreOptions<T> {
  readonly subscribeFact: (listener: () => void) => () => void;
  readonly refresh: () => Promise<void>;
  readonly getSnapshot: () => T;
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
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const start = (): void => {
    if (running) return;
    running = true;
    options.onStart?.();
    stopFact = options.subscribeFact(() => {
      void options.refresh();
    });
    void options.refresh();
  };
  const stop = (): void => {
    if (!running) return;
    running = false;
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
      refresh: options.refresh,
    },
  };
}
