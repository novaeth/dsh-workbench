import { readText, writeText } from '@dsh-workbench/shared';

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
  let snapshot = decode(target.read(key));
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSnapshot(next) {
      if (next === snapshot) return;
      snapshot = next;
      target.write(key, JSON.stringify(next));
      for (const listener of listeners) listener();
    },
  };
}
