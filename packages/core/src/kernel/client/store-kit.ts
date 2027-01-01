export interface StoreListeners {
  subscribe(listener: () => void): () => void;
  notify(): void;
  clear(): void;
}

export function createListeners(): StoreListeners {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => {
      for (const listener of [...listeners]) listener();
    },
    clear: () => {
      listeners.clear();
    },
  };
}

export interface StoreSession<S> {
  snapshot(): S;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface Store<S> {
  snapshot(): S;
  subscribe(listener: () => void): () => void;
  set(next: S): void;
}

export function createStore<S>(
  initial: S,
  same: (left: S, right: S) => boolean = (left, right) => Object.is(left, right),
): Store<S> {
  let state = initial;
  const listeners = createListeners();
  return {
    snapshot: () => state,
    subscribe: listeners.subscribe,
    set: (next) => {
      if (same(state, next)) return;
      state = next;
      listeners.notify();
    },
  };
}

export interface SnapshotChannel<S> {
  snapshot(): S;
  publish(): void;
  subscribe(listener: () => void): () => void;
  clear(): void;
}

export function createSnapshotChannel<S extends object>(
  read: () => S,
  same: (left: S, right: S) => boolean = sameFields,
): SnapshotChannel<S> {
  let current = read();
  const listeners = createListeners();
  return {
    snapshot: () => current,
    publish: () => {
      const next = read();
      if (same(current, next)) return;
      current = next;
      listeners.notify();
    },
    subscribe: listeners.subscribe,
    clear: listeners.clear,
  };
}

export interface Lifetime {
  readonly disposed: boolean;
  startOnce(run: () => void): boolean;
  onDispose(fn: () => void): () => void;
  dispose(): void;
}

export function createLifetime(): Lifetime {
  let disposed = false;
  let started = false;
  const cleanups: (() => void)[] = [];
  return {
    get disposed() {
      return disposed;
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
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const fn of cleanups.splice(0).reverse()) fn();
    },
  };
}

export interface TimerFns {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval?(run: () => void, ms: number): unknown;
  clearInterval?(handle: unknown): void;
  now?(): number;
}

export interface IntervalTimerFns extends TimerFns {
  setInterval(run: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface ClockTimerFns extends TimerFns {
  now(): number;
}

export const browserTimers: ClockTimerFns & IntervalTimerFns = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  setInterval: (run, ms) => globalThis.setInterval(run, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
  now: () => Date.now(),
};

export interface TimerSlot {
  active: boolean;
  handle: unknown;
}

export function createTimerSlot(): TimerSlot {
  return { active: false, handle: undefined };
}

export function armTimer(
  slot: TimerSlot,
  schedule: (run: () => void, ms: number) => unknown,
  ms: number,
  run: () => void,
): void {
  slot.active = true;
  slot.handle = schedule(() => {
    slot.active = false;
    slot.handle = undefined;
    run();
  }, ms);
}

export function cancelTimer(slot: TimerSlot, clear: (handle: unknown) => void): void {
  if (!slot.active) return;
  slot.active = false;
  const handle = slot.handle;
  slot.handle = undefined;
  clear(handle);
}

export function sameItems<T>(left: readonly T[], right: readonly T[]): boolean {
  return left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
}

export function sameRecord<T>(
  left: Readonly<Record<string, T>>,
  right: Readonly<Record<string, T>>,
): boolean {
  const entries = Object.entries(left);
  return (
    entries.length === Object.keys(right).length &&
    entries.every(([key, value]) => right[key] === value)
  );
}

type FieldComparators<T> = { readonly [K in keyof T]?: (left: T[K], right: T[K]) => boolean };

export function sameFields<T extends object>(
  left: T,
  right: T,
  comparators?: FieldComparators<T>,
): boolean {
  const keys = Object.keys(left) as (keyof T)[];
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => {
    const same = comparators?.[key];
    if (same !== undefined) return same(left[key], right[key]);
    const a = left[key];
    const b = right[key];
    if (Array.isArray(a) && Array.isArray(b)) return sameItems(a, b);
    return Object.is(a, b);
  });
}

export function sameNullable<T>(
  left: T | null,
  right: T | null,
  same: (a: T, b: T) => boolean,
): boolean {
  if (left === null || right === null) return left === right;
  return same(left, right);
}

export function bindIntents<S extends object, I extends object, K extends keyof I>(
  snapshot: S,
  session: I,
  intents: readonly K[],
): S & Pick<I, K> {
  const bound = { ...snapshot } as Record<PropertyKey, unknown>;
  for (const key of intents) bound[key] = session[key];
  return bound as S & Pick<I, K>;
}
export interface SharedStoreOptions<S> {
  readonly initial: S;
  readonly start: () => void;
  readonly stop: () => void;
}

export interface SharedStore<S> {
  subscribe(listener: () => void): () => void;
  get(): S;
  set(next: S): void;
  reset(): void;
}

export function createSharedStore<S>(options: SharedStoreOptions<S>): SharedStore<S> {
  let value = options.initial;
  let watchers = 0;
  const listeners = createListeners();
  const reset = (): void => {
    try {
      if (watchers > 0) options.stop();
    } finally {
      value = options.initial;
      watchers = 0;
      listeners.clear();
    }
  };
  return {
    subscribe: (listener) => {
      const stopListening = listeners.subscribe(listener);
      watchers += 1;
      if (watchers === 1) {
        try {
          options.start();
        } catch (error) {
          watchers -= 1;
          stopListening();
          throw error;
        }
      }
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        stopListening();
        if (watchers === 0) return;
        watchers -= 1;
        if (watchers !== 0) return;
        try {
          options.stop();
        } finally {
          value = options.initial;
        }
      };
    },
    get: () => value,
    set: (next) => {
      if (Object.is(value, next)) return;
      value = next;
      listeners.notify();
    },
    reset,
  };
}
