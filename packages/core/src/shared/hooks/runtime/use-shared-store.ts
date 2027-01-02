import { useRef, useSyncExternalStore } from 'react';
import type { SharedStore } from '@/kernel/client/store-kit';

export function useSharedValue<S>(store: SharedStore<S>): S {
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}

export function useSharedSelector<S, T>(
  store: SharedStore<S>,
  pick: (value: S) => T,
  same: (left: T, right: T) => boolean = Object.is,
): T {
  const cache = useRef<{ readonly value: S; readonly picked: T } | null>(null);
  const read = (): T => {
    const value = store.snapshot();
    const previous = cache.current;
    if (previous !== null && Object.is(previous.value, value)) return previous.picked;
    const picked = pick(value);
    if (previous !== null && same(previous.picked, picked)) {
      cache.current = { value, picked: previous.picked };
      return previous.picked;
    }
    cache.current = { value, picked };
    return picked;
  };
  return useSyncExternalStore(store.subscribe, read, read);
}
