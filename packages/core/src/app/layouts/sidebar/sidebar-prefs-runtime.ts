import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { createPanelPinsStore, type PanelPinsStore } from './panel/panel-pins-store';
import { createRecentPrefsStore, type RecentPrefsStore } from './recent/recent-prefs';

export interface SidebarPrefsRuntime {
  readonly pins: PanelPinsStore;
  readonly prefs: RecentPrefsStore;
  dispose(): void;
}

export function createSidebarPrefsRuntime(): SidebarPrefsRuntime {
  const pins = createPanelPinsStore();
  const prefs = createRecentPrefsStore();
  return { pins, prefs, dispose: () => {} };
}

const slot = createRuntimeSlot(createSidebarPrefsRuntime());

export const installSidebarPrefsRuntime = slot.install;
export const sidebarPrefsRuntime = slot.current;
