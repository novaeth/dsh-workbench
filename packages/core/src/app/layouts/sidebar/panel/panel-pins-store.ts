import { STORAGE_KEY_PANEL_PINS } from '@dsh-workbench/shared';
import { unpinnedFromText, withPanelPinned } from './panel-pins';
import {
  createLocalSnapshotStore,
  type LocalSnapshotPersistence,
} from '@/shared/hooks/runtime/browser-prefs';

export interface PanelPinsStore {
  getSnapshot(): readonly string[];
  subscribe(listener: () => void): () => void;
  setPinned(panelId: string, pinned: boolean): void;
}

export function createPanelPinsStore(persistence?: LocalSnapshotPersistence): PanelPinsStore {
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
