import { readText, writeText } from '@dsh-workbench/shared';
import { createStore } from '@/kernel/client/store-kit';

export interface LocalSnapshotPersistence {
  read(key: string): string | null;
  write(key: string, value: string | null): void;
}

export interface LocalSnapshotStore<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  setSnapshot(next: T): void;
}

export interface RawKey {
  read(): string | null;
  write(value: string | null): void;
}

export const browserPersistence: LocalSnapshotPersistence = { read: readText, write: writeText };

export function createLocalSnapshotStore<T>(
  key: string,
  decode: (text: string | null) => T,
  persistence: LocalSnapshotPersistence = browserPersistence,
): LocalSnapshotStore<T> {
  const store = createStore<T>(decode(persistence.read(key)));
  return {
    getSnapshot: () => store.snapshot(),
    subscribe: store.subscribe,
    setSnapshot(next) {
      if (next === store.snapshot()) return;
      persistence.write(key, JSON.stringify(next));
      store.set(next);
    },
  };
}

export function flagStore(
  key: string,
  fallback: boolean,
  persistence: LocalSnapshotPersistence = browserPersistence,
): LocalSnapshotStore<boolean> {
  return createLocalSnapshotStore(
    key,
    (text) => (text === null ? fallback : text === 'true'),
    persistence,
  );
}

export function rawKey(
  key: string,
  persistence: LocalSnapshotPersistence = browserPersistence,
): RawKey {
  return {
    read: () => persistence.read(key),
    write: (value) => persistence.write(key, value),
  };
}
