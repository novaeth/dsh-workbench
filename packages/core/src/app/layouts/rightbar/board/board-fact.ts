import type { BoardProbe } from '@dsh-workbench/shared';
import { createListeners } from '@/kernel/client/store-kit';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

export const BOARD_PROBE_UNKNOWN: BoardProbe = {
  workbench: true,
  where: '',
  bar: false,
  board: '',
  open: false,
  drawn: false,
};

export interface BoardFactRuntime {
  probe(): BoardProbe;
  publish(next: BoardProbe): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function same(left: BoardProbe, right: BoardProbe): boolean {
  return (
    left.workbench === right.workbench &&
    left.where === right.where &&
    left.bar === right.bar &&
    left.board === right.board &&
    left.open === right.open &&
    left.drawn === right.drawn
  );
}

export function createBoardFactRuntime(): BoardFactRuntime {
  let probe: BoardProbe = BOARD_PROBE_UNKNOWN;
  const listeners = createListeners();
  return {
    probe: () => probe,
    publish: (next) => {
      if (same(next, probe)) return;
      probe = next;
      listeners.notify();
    },
    subscribe: (listener) =>
      listeners.subscribe(() => {
        try {
          listener();
        } catch {
        }
      }),
    dispose: () => {
      probe = BOARD_PROBE_UNKNOWN;
      listeners.clear();
    },
  };
}

const slot = createRuntimeSlot(createBoardFactRuntime());

export function installBoardFactRuntime(runtime: BoardFactRuntime): void {
  slot.install(runtime);
}

export function boardProbe(): BoardProbe {
  return slot.current().probe();
}

export function publishBoardProbe(next: BoardProbe): void {
  slot.current().publish(next);
}

export function subscribeBoardProbe(listener: () => void): () => void {
  return slot.current().subscribe(listener);
}
