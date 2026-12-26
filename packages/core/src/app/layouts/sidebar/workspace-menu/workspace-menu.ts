import type {
  DshContextMenus,
  DshContextMenuTarget,
  DshMenuActionView,
  DshMenuResolution,
  DshObservable,
  WorkspaceId,
  WorkspaceView,
} from '@dsh-workbench/shared';
import type { WorkspaceMenuOpen } from '../workspace/WorkspaceRowAction';
import { displayNameOf } from '../workspace-state/workspace-name';

export interface WorkspaceDeleteTarget {
  readonly label: string;
  readonly index: number;
}

export interface WorkspaceMenuState {
  readonly workspaceId: string | null;
  readonly deleteTarget: WorkspaceDeleteTarget | null;
  readonly deleteRequest: WorkspaceView | null;
  readonly pickerClose: number;
}

export interface WorkspaceMenuController {
  readonly state: DshObservable<WorkspaceMenuState>;
  open(workspace: WorkspaceView, open: WorkspaceMenuOpen): void;
  close(): void;
  dismissDelete(): void;
  markPointerInPicker(): void;
}

export interface WorkspaceMenuDeps {
  readonly menus: () => DshContextMenus | undefined;
  readonly document?: Document | undefined;
  readonly workspaceOf?: ((workspaceId: string) => WorkspaceView | undefined) | undefined;
  readonly canDelete?: ((workspace: WorkspaceView) => boolean) | undefined;
}

type WorkspaceMenuData = Omit<WorkspaceMenuState, 'pickerClose'>;

const CLOSED: WorkspaceMenuData = {
  workspaceId: null,
  deleteTarget: null,
  deleteRequest: null,
};

export function deleteTargetOf(actions: readonly DshMenuActionView[]): WorkspaceDeleteTarget | undefined {
  const main = actions.filter((action) => action.afterContent !== true);
  const index = main.findIndex((action) => action.id.startsWith('workspace.delete/'));
  if (index < 0) return undefined;
  const target = main[index];
  return target === undefined ? undefined : { label: target.label, index };
}

export function matchesWorkspaceDeleteRow(
  rows: readonly Element[],
  row: Element,
  expected: WorkspaceDeleteTarget,
): boolean {
  if (rows[expected.index] !== row) return false;
  return (row.textContent ?? '').trim().startsWith(expected.label);
}

export function workspaceMenuExternalTrigger(state: WorkspaceMenuState, node: Node): boolean {
  return (
    state.workspaceId !== null &&
    node instanceof Element &&
    node.closest('[role="menu"][data-context-menu]') !== null
  );
}

export function createWorkspaceMenu(deps: WorkspaceMenuDeps): WorkspaceMenuController {
  const listeners = new Set<() => void>();
  let snapshot: WorkspaceMenuState = { ...CLOSED, pickerClose: 0 };
  let watched: DshContextMenus | undefined;
  let detachActive: (() => void) | undefined;
  let resolution: DshMenuResolution | undefined;
  let detachResolution: (() => void) | undefined;
  let clickListening = false;
  let syncClick = (): void => {};
  let pointerInPicker = false;
  const doc = deps.document ?? (typeof document === 'undefined' ? undefined : document);

  const pointerDown = (): void => {
    pointerInPicker = false;
  };
  if (typeof doc?.addEventListener === 'function') {
    doc.addEventListener('pointerdown', pointerDown, true);
  }

  const publish = (next: WorkspaceMenuData): void => {
    const pickerClose =
      snapshot.workspaceId !== null && next.workspaceId === null && !pointerInPicker
        ? snapshot.pickerClose + 1
        : snapshot.pickerClose;
    if (
      snapshot.workspaceId === next.workspaceId &&
      snapshot.deleteTarget?.label === next.deleteTarget?.label &&
      snapshot.deleteTarget?.index === next.deleteTarget?.index &&
      snapshot.deleteRequest?.workspaceId === next.deleteRequest?.workspaceId &&
      snapshot.pickerClose === pickerClose
    ) {
      return;
    }
    snapshot = { ...next, pickerClose };
    syncClick();
    for (const listener of listeners) listener();
  };

  const menuClosed = (): WorkspaceMenuData => ({
    workspaceId: null,
    deleteTarget: null,
    deleteRequest: snapshot.deleteRequest,
  });

  const releaseResolution = (): void => {
    detachResolution?.();
    detachResolution = undefined;
    resolution?.dispose();
    resolution = undefined;
  };

  const publishTarget = (menus: DshContextMenus, target: DshContextMenuTarget | null): void => {
    releaseResolution();
    if (target === null || target.kind !== 'workspace') {
      publish(menuClosed());
      return;
    }
    const workspaceId = String(target.value.workspaceId);
    const next = menus.resolve(target);
    resolution = next;
    const update = (): void => {
      publish({
        workspaceId,
        deleteTarget: deleteTargetOf(next.source.getSnapshot()) ?? null,
        deleteRequest: snapshot.deleteRequest,
      });
    };
    detachResolution = next.source.subscribe(update);
    update();
  };

  const watch = (): void => {
    const live = deps.menus();
    if (live === watched) return;
    detachActive?.();
    detachActive = undefined;
    watched = live;
    if (live === undefined) {
      releaseResolution();
      publish(menuClosed());
      return;
    }
    detachActive = live.active.subscribe(() => publishTarget(live, live.active.getSnapshot()));
    publishTarget(live, live.active.getSnapshot());
  };

  watch();

  const onClick = (event: MouseEvent): void => {
    if (snapshot.workspaceId === null || snapshot.deleteTarget === null) return;
    const row = event.target instanceof Element ? event.target.closest('button[role="menuitem"]') : null;
    if (row === null) return;
    const menu = row.closest('[role="menu"][data-context-menu]');
    if (menu === null) return;
    const rows = [...menu.querySelectorAll('button[role="menuitem"]')];
    if (!matchesWorkspaceDeleteRow(rows, row, snapshot.deleteTarget)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const workspace = deps.workspaceOf?.(snapshot.workspaceId);
    deps.menus()?.close();
    if (workspace === undefined || deps.canDelete?.(workspace) !== true) return;
    publish({
      workspaceId: null,
      deleteTarget: null,
      deleteRequest: workspace,
    });
  };

  syncClick = (): void => {
    const needed = snapshot.workspaceId !== null && snapshot.deleteTarget !== null;
    if (needed === clickListening) return;
    if (typeof doc?.addEventListener !== 'function' || typeof doc.removeEventListener !== 'function') return;
    if (needed) {
      doc.addEventListener('click', onClick, true);
      clickListening = true;
    } else {
      doc.removeEventListener('click', onClick, true);
      clickListening = false;
    }
  };
  syncClick();

  return {
    state: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    open(workspace, openMenu) {
      const live = deps.menus();
      if (live === undefined) return;
      watch();
      const active = live.active.getSnapshot();
      if (openMenu.mode === 'toggle' && active?.kind === 'workspace' && active.value.workspaceId === workspace.workspaceId) {
        live.close();
        return;
      }
      const { dir, name } = displayNameOf(workspace);
      live.open(
        {
          kind: 'workspace',
          value: {
            workspaceId: workspace.workspaceId as WorkspaceId,
            path: workspace.path,
            displayTitle: name === '' ? dir : name,
          },
        },
        openMenu.point,
      );
    },
    close() {
      deps.menus()?.close();
    },
    dismissDelete() {
      publish({
        workspaceId: snapshot.workspaceId,
        deleteTarget: snapshot.deleteTarget,
        deleteRequest: null,
      });
    },
    markPointerInPicker() {
      pointerInPicker = true;
    },
  };
}
