import type { BoardProbe } from '@dsh-workbench/shared';
import { createListeners } from '@/kernel/client/store-kit';
import { bindRuntimeSlot } from '@/kernel/client/runtime-slot';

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

const slot = bindRuntimeSlot(createBoardFactRuntime());

export const installBoardFactRuntime = (next: BoardFactRuntime): void => slot.install(next);
export const boardProbe = (): BoardProbe => slot.methods.probe();
export const publishBoardProbe = (next: BoardProbe): void => slot.methods.publish(next);
export const subscribeBoardProbe = (listener: () => void): (() => void) => slot.methods.subscribe(listener);
