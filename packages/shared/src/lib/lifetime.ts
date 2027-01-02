export interface LifetimeTicket {
  readonly id: number;
  current(): boolean;
}

export interface LatestTicketSequence {
  latest(): LifetimeTicket;
  invalidate(): void;
  reset(): void;
  currentId(): number;
}

export function createLatestTicketSequence(): LatestTicketSequence {
  let seq = 0;
  let newest: LifetimeTicket | null = null;
  return {
    latest() {
      seq += 1;
      const ticket: LifetimeTicket = { id: seq, current: () => newest === ticket };
      newest = ticket;
      return ticket;
    },
    invalidate() {
      newest = null;
    },
    reset() {
      newest = null;
      seq = 0;
    },
    currentId: () => newest?.id ?? seq,
  };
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
  const tickets = createLatestTicketSequence();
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
      const ticket = tickets.latest();
      return { id: ticket.id, current: () => !disposed && ticket.current() };
    },
    invalidateLatest() {
      tickets.invalidate();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      tickets.invalidate();
      for (const fn of cleanups.splice(0).reverse()) fn();
    },
  };
}

export interface OnceGate {
  readonly done: boolean;
  run(action: () => void): boolean;
  close(): void;
}

export function abortErrorOf(message: string): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

export function onceOf(): OnceGate {
  let done = false;
  return {
    get done() {
      return done;
    },
    run(action) {
      if (done) return false;
      done = true;
      action();
      return true;
    },
    close() {
      done = true;
    },
  };
}
