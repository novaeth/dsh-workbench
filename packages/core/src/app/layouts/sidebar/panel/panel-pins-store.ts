import { STORAGE_KEY_PANEL_PINS } from '@dsh-workbench/shared';
import { unpinnedFromText, withPanelPinned } from './panel-pins';
import { createLocalSnapshotStore, type LocalSnapshotPersistence } from '../local-snapshot-store';

export type PanelPinsPersistence = LocalSnapshotPersistence;

export interface PanelPinsStore {
  getSnapshot(): readonly string[];
  subscribe(listener: () => void): () => void;
  setPinned(panelId: string, pinned: boolean): void;
}

export function createPanelPinsStore(
  persistence?: PanelPinsPersistence,
): PanelPinsStore {
  const base = createLocalSnapshotStore(STORAGE_KEY_PANEL_PINS, unpinnedFromText, persistence);
  return {
    getSnapshot: base.getSnapshot,
    subscribe: base.subscribe,
    setPinned(panelId, pinned) {
      base.setSnapshot(withPanelPinned(base.getSnapshot(), panelId, pinned));
    },
  };
}

export const panelPinsStore = createPanelPinsStore();
