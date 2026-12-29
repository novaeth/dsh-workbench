import { createListeners } from '@/kernel/client/store-kit';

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
  let count = 0;
  const listeners = createListeners();

  const sync = (): void => {
    const next = read();
    if (next === value) return;
    value = next;
    listeners.notify();
  };

  return {
    getSnapshot: () => value,

    subscribe(listener) {
      count += 1;
      const stop = listeners.subscribe(listener);
      if (!watching) {
        watching = true;
        stops = watches.map((watch) => watch.subscribe(sync));
        sync();
      }
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        stop();
        count -= 1;
        if (count === 0 && watching) {
          watching = false;
          for (const one of stops) one();
          stops = [];
        }
      };
    },
  };
}
