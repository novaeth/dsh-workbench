import type { BoardProbe } from '@dsh-workbench/shared';
import { createListeners } from '@/kernel/client/store-kit';

export const BOARD_PROBE_UNKNOWN: BoardProbe = {
  workbench: true,
  where: '',
  bar: false,
  board: '',
  open: false,
  drawn: false,
};

let probe: BoardProbe = BOARD_PROBE_UNKNOWN;
const listeners = createListeners();

export function boardProbe(): BoardProbe {
  return probe;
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

export function publishBoardProbe(next: BoardProbe): void {
  if (same(next, probe)) return;
  probe = next;
  listeners.notify();
}

export function subscribeBoardProbe(listener: () => void): () => void {
  return listeners.subscribe(() => {
    try {
      listener();
    } catch {
    }
  });
}
