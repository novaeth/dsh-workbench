import { panelDropTarget, rowAtPoint, type PanelRow } from './board-selection';

export interface DragPoint {
  readonly x: number;
  readonly y: number;
}

export interface DragBox {
  readonly top: number;
  readonly bottom: number;
}

export type BoardDragPhase =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'dragging';
      readonly from: number;
      readonly over: number | null;
      readonly at?: DragPoint | undefined;
    };

export const idleBoardDrag: BoardDragPhase = { kind: 'idle' };

export interface BoardDragMove {
  readonly action: 'move';
  readonly id: string;
  readonly index: number;
}

export interface BoardDragStep {
  readonly phase: BoardDragPhase;
  readonly commit: BoardDragMove | null;
}

function dropTargetAt(rows: readonly PanelRow[], boxes: readonly DragBox[], y: number): number | null {
  return panelDropTarget(rows, rowAtPoint(boxes, y));
}

export function boardDragStarted(
  rows: readonly PanelRow[],
  index: number,
  at: DragPoint,
): BoardDragPhase {
  if (rows[index]?.shown !== true) return idleBoardDrag;
  return { kind: 'dragging', from: index, over: index, at };
}

export function boardDragMoved(
  rows: readonly PanelRow[],
  boxes: readonly DragBox[],
  phase: BoardDragPhase,
  at: DragPoint,
): BoardDragPhase {
  if (phase.kind !== 'dragging') return phase;
  return { kind: 'dragging', from: phase.from, over: dropTargetAt(rows, boxes, at.y), at };
}

export function boardDragDropped(
  rows: readonly PanelRow[],
  boxes: readonly DragBox[],
  phase: BoardDragPhase,
  y: number,
): BoardDragStep {
  if (phase.kind !== 'dragging') return { phase: idleBoardDrag, commit: null };
  const moved = rows[phase.from];
  const over = dropTargetAt(rows, boxes, y);
  const commit =
    moved === undefined || over === null || over === phase.from
      ? null
      : { action: 'move' as const, id: moved.id, index: over };
  return { phase: idleBoardDrag, commit };
}

export function boardDragCancelled(): BoardDragPhase {
  return idleBoardDrag;
}
