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
}

export interface WorkspaceMenuController {
  readonly state: DshObservable<WorkspaceMenuState>;
  open(workspace: WorkspaceView, open: WorkspaceMenuOpen): void;
  close(): void;
}

export interface WorkspaceMenuDeps {
  readonly menus: () => DshContextMenus | undefined;
}

const CLOSED: WorkspaceMenuState = {
  workspaceId: null,
  deleteTarget: null,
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

export function createWorkspaceMenu(deps: WorkspaceMenuDeps): WorkspaceMenuController {
  const listeners = new Set<() => void>();
  let snapshot = CLOSED;
  let watched: DshContextMenus | undefined;
  let detachActive: (() => void) | undefined;
  let resolution: DshMenuResolution | undefined;
  let detachResolution: (() => void) | undefined;

  const publish = (next: WorkspaceMenuState): void => {
    if (
      snapshot.workspaceId === next.workspaceId &&
      snapshot.deleteTarget?.label === next.deleteTarget?.label &&
      snapshot.deleteTarget?.index === next.deleteTarget?.index
    ) {
      return;
    }
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const releaseResolution = (): void => {
    detachResolution?.();
    detachResolution = undefined;
    resolution?.dispose();
    resolution = undefined;
  };

  const publishTarget = (menus: DshContextMenus, target: DshContextMenuTarget | null): void => {
    releaseResolution();
    if (target === null || target.kind !== 'workspace') {
      publish(CLOSED);
      return;
    }
    const workspaceId = String(target.value.workspaceId);
    const next = menus.resolve(target);
    resolution = next;
    const update = (): void => {
      publish({ workspaceId, deleteTarget: deleteTargetOf(next.source.getSnapshot()) ?? null });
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
      publish(CLOSED);
      return;
    }
    detachActive = live.active.subscribe(() => publishTarget(live, live.active.getSnapshot()));
    publishTarget(live, live.active.getSnapshot());
  };

  watch();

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
  };
}
