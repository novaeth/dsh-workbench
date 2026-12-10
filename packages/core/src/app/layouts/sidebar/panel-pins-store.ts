import { readText, writeText, STORAGE_KEY_PANEL_PINS } from '@dsh-workbench/shared';
import { unpinnedFromText, withPanelPinned } from './panel-pins';

export interface PanelPinsPersistence {
  read(key: string): string | null;
  write(key: string, value: string | null): void;
}

export interface PanelPinsStore {
  getSnapshot(): readonly string[];
  subscribe(listener: () => void): () => void;
  setPinned(panelId: string, pinned: boolean): void;
}

const browserPersistence: PanelPinsPersistence = { read: readText, write: writeText };

export function createPanelPinsStore(
  persistence: PanelPinsPersistence = browserPersistence,
): PanelPinsStore {
  let unpinned = unpinnedFromText(persistence.read(STORAGE_KEY_PANEL_PINS));
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => unpinned,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setPinned(panelId, pinned) {
      const next = withPanelPinned(unpinned, panelId, pinned);
      if (next === unpinned) return;
      unpinned = next;
      persistence.write(STORAGE_KEY_PANEL_PINS, JSON.stringify(next));
      for (const listener of listeners) listener();
    },
  };
}

export const panelPinsStore = createPanelPinsStore();
