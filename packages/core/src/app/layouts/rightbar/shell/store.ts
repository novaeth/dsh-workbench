import type { PanelStep } from '@dsh-workbench/shared';
import { STORAGE_KEY_RIGHTBAR, STORAGE_KEY_RIGHTBAR_COLUMN } from '@dsh-workbench/shared';
import { readText, writeText } from '@dsh-workbench/shared';
import { createStore } from '@/kernel/client/store-kit';

export type { PanelStep } from '@dsh-workbench/shared';

export type RightbarColumn = 'workbench' | 'dsh';

export interface LongTaskDetailRef {
  readonly unit: string;
  readonly id: string;
}

export interface RightbarState {
  readonly expanded: boolean;
  readonly column: RightbarColumn;
  readonly trail: readonly PanelStep[];
  readonly detail: LongTaskDetailRef | null;
}

export interface RightbarStore {
  getSnapshot(): RightbarState;
  subscribe(listener: () => void): () => void;
  setExpanded(expanded: boolean): void;
  toggleExpanded(): void;
  setColumn(column: RightbarColumn): void;
  open(step: PanelStep): void;
  goTo(index: number): void;
  back(): void;
  openDetail(unit: string, id: string): void;
  closeDetail(): void;
  dispose(): void;
}

export interface RightbarPersistence {
  readFlag(key: string, fallback: boolean): boolean;
  writeFlag(key: string, value: boolean): void;
  readText(key: string): string | null;
  writeText(key: string, value: string | null): void;
}

export function readFlag(key: string, fallback: boolean): boolean {
  const raw = readText(key);
  if (raw === null) return fallback;
  return raw === 'true';
}

export function writeFlag(key: string, value: boolean): void {
  writeText(key, value ? 'true' : 'false');
}

const browserPersistence: RightbarPersistence = { readFlag, writeFlag, readText, writeText };

export const RIGHTBAR_DEFAULT_EXPANDED = true;

export const RIGHTBAR_DEFAULT_COLUMN: RightbarColumn = 'workbench';

export interface RightbarColumnPressed {
  readonly workbench: boolean;
  readonly dsh: boolean;
}

export function pressedColumns(state: RightbarState, dshExpanded: boolean): RightbarColumnPressed {
  return {
    workbench: state.column === 'workbench' && state.expanded,
    dsh: state.column === 'dsh' && dshExpanded,
  };
}

const BOARD_STEP: PanelStep = { kind: 'board' };

function readColumn(persistence: RightbarPersistence): RightbarColumn {
  return persistence.readText(STORAGE_KEY_RIGHTBAR_COLUMN) === 'dsh' ? 'dsh' : RIGHTBAR_DEFAULT_COLUMN;
}

export function createRightbarStore(persistence: RightbarPersistence = browserPersistence): RightbarStore {
  const store = createStore<RightbarState>(
    {
      expanded: persistence.readFlag(STORAGE_KEY_RIGHTBAR, RIGHTBAR_DEFAULT_EXPANDED),
      column: readColumn(persistence),
      trail: [BOARD_STEP],
      detail: null,
    },
    sameState,
  );
  let disposed = false;

  function commit(next: RightbarState): void {
    if (disposed) return;
    store.set(next);
  }

  function setTrail(trail: readonly PanelStep[]): void {
    const state = store.snapshot();
    commit({
      expanded: state.expanded,
      column: state.column,
      trail: trail.length === 0 ? [BOARD_STEP] : trail,
      detail: null,
    });
  }

  function setExpandedValue(expanded: boolean): void {
    if (disposed) return;
    const state = store.snapshot();
    if (expanded === state.expanded) return;
    persistence.writeFlag(STORAGE_KEY_RIGHTBAR, expanded);
    commit({ expanded, column: state.column, trail: state.trail, detail: state.detail });
  }

  return {
    getSnapshot: () => store.snapshot(),

    subscribe: store.subscribe,

    setExpanded: setExpandedValue,

    toggleExpanded() {
      setExpandedValue(!store.snapshot().expanded);
    },

    setColumn(column) {
      if (disposed) return;
      const state = store.snapshot();
      if (column === state.column) return;
      persistence.writeText(STORAGE_KEY_RIGHTBAR_COLUMN, column);
      commit({ expanded: state.expanded, column, trail: state.trail, detail: state.detail });
    },

    open(step) {
      const state = store.snapshot();
      const top = state.trail[state.trail.length - 1];
      if (top !== undefined && sameStep(top, step)) {
        if (state.detail !== null) {
          commit({ expanded: state.expanded, column: state.column, trail: state.trail, detail: null });
        }
        return;
      }
      setTrail([...state.trail, step]);
    },

    goTo(index) {
      const state = store.snapshot();
      if (index < 0 || index >= state.trail.length) return;
      setTrail(state.trail.slice(0, index + 1));
    },

    back() {
      const state = store.snapshot();
      if (state.trail.length <= 1) return;
      setTrail(state.trail.slice(0, -1));
    },

    openDetail(unit, id) {
      const state = store.snapshot();
      commit({ expanded: state.expanded, column: state.column, trail: state.trail, detail: { unit, id } });
    },

    closeDetail() {
      const state = store.snapshot();
      if (state.detail === null) return;
      commit({ expanded: state.expanded, column: state.column, trail: state.trail, detail: null });
    },

    dispose() {
      disposed = true;
    },
  };
}

function sameState(left: RightbarState, right: RightbarState): boolean {
  return (
    left.expanded === right.expanded &&
    left.column === right.column &&
    left.trail === right.trail &&
    sameDetail(left.detail, right.detail)
  );
}

function sameStep(a: PanelStep, b: PanelStep): boolean {
  return a.kind === b.kind;
}

function sameDetail(a: LongTaskDetailRef | null, b: LongTaskDetailRef | null): boolean {
  return a === b || (a !== null && b !== null && a.unit === b.unit && a.id === b.id);
}
