export interface LifetimeTicket {
  readonly id: number;
  current(): boolean;
}

export interface Lifetime {
  readonly disposed: boolean;
  readonly started: boolean;
  startOnce(run: () => void): boolean;
  onDispose(fn: () => void): () => void;
  latest(): LifetimeTicket;
  invalidateLatest(): void;
  dispose(): void;
}

export function createLifetime(): Lifetime {
  let disposed = false;
  let started = false;
  let seq = 0;
  let newest: LifetimeTicket | null = null;
  const cleanups: (() => void)[] = [];
  return {
    get disposed() {
      return disposed;
    },
    get started() {
      return started;
    },
    startOnce(run) {
      if (started || disposed) return false;
      started = true;
      run();
      return true;
    },
    onDispose(fn) {
      if (disposed) {
        fn();
        return () => {};
      }
      cleanups.push(fn);
      return () => {
        const at = cleanups.indexOf(fn);
        if (at !== -1) cleanups.splice(at, 1);
      };
    },
    latest() {
      seq += 1;
      const ticket: LifetimeTicket = {
        id: seq,
        current: () => !disposed && newest === ticket,
      };
      if (!disposed) newest = ticket;
      return ticket;
    },
    invalidateLatest() {
      newest = null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      newest = null;
      for (const fn of cleanups.splice(0).reverse()) fn();
    },
  };
}
