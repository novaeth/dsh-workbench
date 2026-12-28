export interface SessionStore<S> {
  snapshot(): S;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface SessionListeners {
  subscribe(listener: () => void): () => void;
  notify(): void;
}

export function createSessionListeners(): SessionListeners {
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
  };
}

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

export function bindSession<S extends object, I extends object, K extends keyof I>(
  snapshot: S,
  session: I,
  intents: readonly K[],
): S & Pick<I, K> {
  const bound = { ...snapshot } as Record<PropertyKey, unknown>;
  for (const key of intents) bound[key] = session[key];
  return bound as S & Pick<I, K>;
}
