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

export interface TimerFns {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const browserTimers: TimerFns = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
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