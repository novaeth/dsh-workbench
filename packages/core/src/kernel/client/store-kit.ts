import { onceOf, systemTimers } from '@dsh-workbench/shared';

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

export interface SnapshotChannel<S> extends Store<S> {
  publish(): void;
  clear(): void;
}

export function createSnapshotChannel<S extends object>(
  read: () => S,
  same: (left: S, right: S) => boolean = sameFields,
): SnapshotChannel<S> {
  let store = createStore(read(), same);
  return {
    snapshot: () => store.snapshot(),
    subscribe: (listener) => store.subscribe(listener),
    set: (next) => store.set(next),
    publish: () => {
      store.set(read());
    },
    clear: () => {
      store = createStore(store.snapshot(), same);
    },
  };
}

export { createLifetime } from '@dsh-workbench/shared';
export type { Lifetime, LifetimeTicket } from '@dsh-workbench/shared';

export { armTimer, cancelTimer, createTimerSlot } from '@dsh-workbench/shared';
export type { ClockTimerFns, IntervalTimerFns, TimerFns, TimerSlot } from '@dsh-workbench/shared';
export const browserTimers: import('@dsh-workbench/shared').ClockTimerFns &
  import('@dsh-workbench/shared').IntervalTimerFns = systemTimers;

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

export interface SharedStore<S> extends Store<S> {
  reset(): void;
}

export function createSharedStore<S>(options: SharedStoreOptions<S>): SharedStore<S> {
  let store = createStore(options.initial);
  let watchers = 0;
  const reset = (): void => {
    try {
      if (watchers > 0) options.stop();
    } finally {
      store = createStore(options.initial);
      watchers = 0;
    }
  };
  return {
    snapshot: () => store.snapshot(),
    subscribe: (listener) => {
      const stopListening = store.subscribe(listener);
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
      const release = onceOf();
      return () => {
        release.run(() => {
          stopListening();
          if (watchers > 0) {
            watchers -= 1;
            if (watchers === 0) {
              try {
                options.stop();
              } finally {
                store = createStore(options.initial);
              }
            }
          }
        });
      };
    },
    set: (next) => store.set(next),
    reset,
  };
}
