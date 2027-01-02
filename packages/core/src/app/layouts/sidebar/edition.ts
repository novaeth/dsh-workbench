import { useSyncExternalStore } from 'react';
import type { SidebarEdition } from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import { createRuntimeValueSlot, type RuntimeValueStore } from '@/kernel/client/runtime-slot';

export type SidebarEditionRuntime = RuntimeValueStore<SidebarEdition>;

const editionSlot = createRuntimeValueSlot<SidebarEdition>('official');

export const createSidebarEditionRuntime = (): SidebarEditionRuntime => editionSlot.create();
export const installSidebarEditionRuntime = (runtime: SidebarEditionRuntime): void =>
  editionSlot.install(runtime);
export const subscribeSidebarEdition = editionSlot.subscribe;
export const runtimeSidebarEdition = editionSlot.snapshot;
export const setRuntimeSidebarEdition = editionSlot.set;

export function useRuntimeSidebarEdition(): SidebarEdition {
  return useSyncExternalStore(subscribeSidebarEdition, runtimeSidebarEdition, runtimeSidebarEdition);
}
