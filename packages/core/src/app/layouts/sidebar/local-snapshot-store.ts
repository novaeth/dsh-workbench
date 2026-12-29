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

const BROWSER_PERSISTENCE: LocalSnapshotPersistence = { read: readText, write: writeText };

export function createLocalSnapshotStore<T>(
  key: string,
  decode: (text: string | null) => T,
  persistence?: LocalSnapshotPersistence,
): LocalSnapshotStore<T> {
  const target = persistence ?? BROWSER_PERSISTENCE;
  const store = createStore<T>(decode(target.read(key)));
  return {
    getSnapshot: () => store.snapshot(),
    subscribe: store.subscribe,
    setSnapshot(next) {
      if (next === store.snapshot()) return;
      target.write(key, JSON.stringify(next));
      store.set(next);
    },
  };
}
