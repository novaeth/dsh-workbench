import type { DshSidebarRight } from '@dsh-workbench/shared';
import { createDshSurfaceWatch, DSH_SURFACE_POLL_MS, dshSeatOnScreen } from './dsh-surface';

export interface DshBorrowHost {
  official(): DshSidebarRight | undefined;
  yieldColumn(): void;
  reclaimColumn(): void;
}

export interface DshBorrow {
  open(): boolean;
  use(call?: () => void): void;
  toggle(): void;
  back(): void;
  start(): void;
  dispose(): void;
}

interface DshSidebarRightIn {
  openResourceIn?: (sessionId: string, address: string, options?: unknown) => void;
  openTabIn?: (sessionId: string, kind: string, options?: unknown) => void;
}

export function createDshBorrow(host: DshBorrowHost): DshBorrow {
  let pendingOpen = false;
  let pendingCall: (() => void) | undefined;
  let unsubscribe: (() => void) | undefined;
  let restore: (() => void) | undefined;
  let shimmed = false;

  const expand = (official: DshSidebarRight): boolean => {
    if (official.isExpanded()) return true;
    try {
      official.toggleExpanded();
      return true;
    } catch {
      return false;
    }
  };

  const flush = (): void => {
    const official = host.official();
    if (official === undefined) return;
    if (pendingOpen) {
      if (!expand(official)) {
        watch.arm();
        return;
      }
      pendingOpen = false;
    }
    const call = pendingCall;
    pendingCall = undefined;
    call?.();
  };

  const watch = createDshSurfaceWatch(
    () => host.official()?.mounted.getSnapshot() !== undefined,
    flush,
    DSH_SURFACE_POLL_MS,
  );

  const subscribe = (): void => {
    const official = host.official();
    if (official === undefined || unsubscribe !== undefined) return;
    unsubscribe = official.mounted.subscribe(() => {
      watch.arm();
      flush();
    });
  };

  const enter = (call: (() => void) | undefined): boolean => {
    const official = host.official();
    if (official === undefined) return false;
    if (dshSeatOnScreen(document)) {
      if (!official.isExpanded()) official.toggleExpanded();
      call?.();
      return true;
    }
    subscribe();
    watch.arm();
    host.yieldColumn();
    pendingOpen = true;
    if (call !== undefined) pendingCall = call;
    return false;
  };

  const takeSeat = (call?: () => void): void => {
    shim();
    if (host.official() === undefined) return;
    enter(call);
  };

  const shim = (): void => {
    const official = host.official() as (DshSidebarRight & DshSidebarRightIn) | undefined;
    if (official === undefined || shimmed) return;
    const { openResource, openTab, openResourceIn, openTabIn } = official;
    if (typeof openResource !== 'function' || typeof openTab !== 'function') return;
    shimmed = true;
    const pass = <F extends (...args: never[]) => void>(original: F): F =>
      ((...args: unknown[]) => {
        takeSeat(() => (original as unknown as (...inner: unknown[]) => void).apply(official, args));
      }) as unknown as F;
    official.openResource = pass(openResource);
    official.openTab = pass(openTab);
    if (typeof openTabIn === 'function') official.openTabIn = pass(openTabIn);
    if (typeof openResourceIn === 'function') official.openResourceIn = pass(openResourceIn);
    restore = () => {
      official.openResource = openResource;
      official.openTab = openTab;
      if (openTabIn !== undefined) official.openTabIn = openTabIn;
      if (openResourceIn !== undefined) official.openResourceIn = openResourceIn;
      shimmed = false;
    };
  };

  return {
    open() {
      const official = host.official();
      if (official === undefined) return false;
      return official.mounted.getSnapshot() === undefined || official.isExpanded();
    },

    use: takeSeat,

    toggle() {
      const official = host.official();
      if (official === undefined) return;
      if (!dshSeatOnScreen(document)) {
        pendingOpen = true;
        watch.arm();
        return;
      }
      official.toggleExpanded();
    },

    back() {
      pendingOpen = false;
      pendingCall = undefined;
      watch.disarm();
      host.reclaimColumn();
    },

    start() {
      shim();
      subscribe();
    },

    dispose() {
      unsubscribe?.();
      unsubscribe = undefined;
      watch.disarm();
      restore?.();
      restore = undefined;
    },
  };
}
