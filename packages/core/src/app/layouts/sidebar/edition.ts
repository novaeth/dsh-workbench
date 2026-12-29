import { useSyncExternalStore } from 'react';
import type { SidebarEdition } from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import { createStore } from '@/kernel/client/store-kit';

const store = createStore<SidebarEdition>('official');

export function subscribeSidebarEdition(listener: () => void): () => void {
  return store.subscribe(listener);
}

export function runtimeSidebarEdition(): SidebarEdition {
  return store.snapshot();
}

export function setRuntimeSidebarEdition(next: SidebarEdition): void {
  store.set(next);
}

export function useRuntimeSidebarEdition(): SidebarEdition {
  return useSyncExternalStore(subscribeSidebarEdition, runtimeSidebarEdition, runtimeSidebarEdition);
}
