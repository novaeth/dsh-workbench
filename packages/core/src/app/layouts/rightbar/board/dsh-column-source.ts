export interface DshColumnSource {
  getSnapshot(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface DshColumnWatch {
  subscribe(listener: () => void): () => void;
}

export function createDshColumnSource(read: () => boolean, watches: readonly DshColumnWatch[]): DshColumnSource {
  let value = read();
  let watching = false;
  let stops: Array<() => void> = [];
  const listeners = new Set<() => void>();

  const sync = (): void => {
    const next = read();
    if (next === value) return;
    value = next;
    for (const listener of [...listeners]) listener();
  };

  return {
    getSnapshot: () => value,

    subscribe(listener) {
      listeners.add(listener);
      if (!watching) {
        watching = true;
        stops = watches.map((watch) => watch.subscribe(sync));
        sync();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && watching) {
          watching = false;
          for (const stop of stops) stop();
          stops = [];
        }
      };
    },
  };
}
