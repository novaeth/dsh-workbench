import { describe, expect, it } from 'vitest';
import type { PanelRow } from '../board/board-selection';
import {
  boardDragCancelled,
  boardDragDropped,
  boardDragMoved,
  boardDragStarted,
  idleBoardDrag,
  type BoardDragPhase,
} from '../board/board-drag';

function row(id: string, shown = true, hasCard = true): PanelRow {
  return { id, plugin: false, shown, hasCard, source: 'user' };
}

const ROWS: readonly PanelRow[] = [row('a'), row('b'), row('c')];
const BOXES = [
  { top: 0, bottom: 10 },
  { top: 10, bottom: 20 },
  { top: 20, bottom: 30 },
];

function dragging(from: number): BoardDragPhase {
  return boardDragStarted(ROWS, from, { x: 0, y: 0 });
}

describe('board-drag：拖拽四相与落点写回', () => {
  it('空闲时 begin 一个显示的卡片行才进入 dragging；隐藏行不动', () => {
    expect(boardDragStarted(ROWS, 1, { x: 3, y: 4 })).toEqual({
      kind: 'dragging',
      from: 1,
      over: 1,
      at: { x: 3, y: 4 },
    });
    const hidden: readonly PanelRow[] = [row('a', false)];
    expect(boardDragStarted(hidden, 0, { x: 0, y: 0 })).toEqual(idleBoardDrag);
    expect(boardDragStarted(ROWS, 9, { x: 0, y: 0 })).toEqual(idleBoardDrag);
  });

  it('move 按指针 y 找落点；落在行缝之外是 null，空闲时 move 原样返回', () => {
    const started = dragging(0);
    expect(boardDragMoved(ROWS, BOXES, started, { x: 1, y: 25 })).toMatchObject({ over: 2, from: 0 });
    expect(boardDragMoved(ROWS, BOXES, started, { x: 1, y: 99 })).toMatchObject({ over: null, from: 0 });
    expect(boardDragMoved(ROWS, BOXES, idleBoardDrag, { x: 1, y: 25 })).toEqual(idleBoardDrag);
  });

  it('★ drop 到另一张行：写回一次 move（id + index），相位复位', () => {
    const moved = boardDragMoved(ROWS, BOXES, dragging(0), { x: 0, y: 25 });
    const step = boardDragDropped(ROWS, BOXES, moved, 25);
    expect(step.phase).toEqual(idleBoardDrag);
    expect(step.commit).toEqual({ action: 'move', id: 'a', index: 2 });
  });

  it('drop 回原行 / 落在行外 / 落到隐藏行 / 空闲时 drop：不写回', () => {
    expect(boardDragDropped(ROWS, BOXES, dragging(1), 15).commit).toBeNull();
    expect(boardDragDropped(ROWS, BOXES, dragging(1), 99).commit).toBeNull();
    const withHidden: readonly PanelRow[] = [row('a'), row('b', false)];
    expect(boardDragDropped(withHidden, BOXES, dragging(0), 15).commit).toBeNull();
    expect(boardDragDropped(ROWS, BOXES, idleBoardDrag, 25).commit).toBeNull();
  });

  it('cancel 只复位相位，不产生写回；空闲时 cancel 仍是空闲', () => {
    expect(boardDragCancelled()).toEqual(idleBoardDrag);
    expect(boardDragCancelled()).not.toHaveProperty('commit');
  });
});
