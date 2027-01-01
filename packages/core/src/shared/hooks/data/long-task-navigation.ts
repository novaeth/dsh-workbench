import { systemTimers, type TimerFns } from '@dsh-workbench/shared';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

export interface LongTaskNavigation {
  openDetail(unit: string, id: string): void;
  openWorkspace(path: string, session?: string): void;
}

export interface LongTaskNavigationRuntime {
  set(next: LongTaskNavigation | null): void;
  openDetail(unit: string, id: string): void;
  openWorkspace(path: string, session?: string): void;
  openBootDetail(): void;
  dispose(): void;
}

export function createLongTaskNavigationRuntime(timers: TimerFns = systemTimers): LongTaskNavigationRuntime {
  let navigation: LongTaskNavigation | null = null;
  return {
    set: (next) => {
      navigation = next;
    },
    openDetail: (unit, id) => {
      navigation?.openDetail(unit, id);
    },
    openWorkspace: (path, session) => {
      navigation?.openWorkspace(path, session);
    },
    openBootDetail: () => {
      if (typeof globalThis.location === 'undefined') return;
      const param = new URLSearchParams(globalThis.location.search).get('wbLongTask');
      if (param === null) return;
      const cut = param.indexOf(':');
      if (cut <= 0) return;
      const url = new URL(globalThis.location.href);
      url.searchParams.delete('wbLongTask');
      globalThis.history.replaceState(null, '', url);
      timers.setTimeout(() => {
        navigation?.openDetail(param.slice(0, cut), param.slice(cut + 1));
      }, 0);
    },
    dispose: () => {
      navigation = null;
    },
  };
}

const slot = createRuntimeSlot(createLongTaskNavigationRuntime());

export function installLongTaskNavigationRuntime(runtime: LongTaskNavigationRuntime): void {
  slot.install(runtime);
}

export function setLongTaskNavigation(next: LongTaskNavigation | null): void {
  slot.current().set(next);
}

export function openLongTaskDetailOf(unit: string, id: string): void {
  slot.current().openDetail(unit, id);
}

export function openLongTaskWorkspace(path: string, session?: string): void {
  slot.current().openWorkspace(path, session);
}

export function openBootLongTaskDetail(): void {
  slot.current().openBootDetail();
}
