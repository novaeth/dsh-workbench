import type {
  DshContextMenuTarget,
  DshContextMenus,
  DshMenuActionView,
  DshMenuPoint,
  DshMenuResolution,
  DshObservable,
  WorkspaceId,
  WorkspaceView,
} from '@dsh-workbench/shared';
import type { WorkspaceMenuOpen } from '../workspace/WorkspaceRowAction';
import { displayNameOf } from '../workspace-state/workspace-name';

export interface WorkspaceMenuState {
  readonly target: DshContextMenuTarget | null;
  readonly workspaceId: string | null;
  readonly point: DshMenuPoint | null;
  readonly align: 'start' | 'end';
  readonly actions: readonly DshMenuActionView[];
}

export type WorkspaceMenuSelection =
  | { readonly kind: 'delete'; readonly workspaceId: string | null }
  | { readonly kind: 'menu'; readonly workspaceId: null };

export interface WorkspaceMenuController {
  readonly state: DshObservable<WorkspaceMenuState>;
  open(workspace: WorkspaceView, open: WorkspaceMenuOpen): void;
  close(): void;
  select(id: string): WorkspaceMenuSelection;
}

export interface WorkspaceMenuDeps {
  readonly menus: () => DshContextMenus | undefined;
}

const CLOSED: WorkspaceMenuState = {
  target: null,
  workspaceId: null,
  point: null,
  align: 'end',
  actions: [],
};

function isWorkspaceDelete(view: DshMenuActionView): boolean {
  return view.id.startsWith('workspace.delete/');
}

function actionOf(actions: readonly DshMenuActionView[], id: string): DshMenuActionView | undefined {
  for (const action of actions) {
    if (action.id === id) return action;
    if (action.children === undefined) continue;
    const child = actionOf(action.children, id);
    if (child !== undefined) return child;
  }
  return undefined;
}

export function createWorkspaceMenu(deps: WorkspaceMenuDeps): WorkspaceMenuController {
  const listeners = new Set<() => void>();
  let snapshot = CLOSED;
  let resolution: DshMenuResolution | undefined;
  let detachSource: (() => void) | undefined;

  const publish = (next: WorkspaceMenuState): void => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const release = (): DshMenuResolution | undefined => {
    const current = resolution;
    const detach = detachSource;
    resolution = undefined;
    detachSource = undefined;
    detach?.();
    return current;
  };

  const close = (): void => {
    if (snapshot.target === null && resolution === undefined) return;
    release()?.dispose();
    publish(CLOSED);
  };

  const open = (workspace: WorkspaceView, openMenu: WorkspaceMenuOpen): void => {
    const menus = deps.menus();
    if (menus === undefined) return;
    if (openMenu.mode === 'toggle' && snapshot.workspaceId === workspace.workspaceId) {
      close();
      return;
    }
    release()?.dispose();
    const { dir, name } = displayNameOf(workspace);
    const target: DshContextMenuTarget = {
      kind: 'workspace',
      value: {
        workspaceId: workspace.workspaceId as WorkspaceId,
        path: workspace.path,
        displayTitle: name === '' ? dir : name,
      },
    };
    const next = menus.resolve(target);
    resolution = next;
    detachSource = next.source.subscribe(() => {
      if (snapshot.target !== target) return;
      publish({ ...snapshot, actions: next.source.getSnapshot() });
    });
    publish({
      target,
      workspaceId: workspace.workspaceId,
      point: openMenu.point,
      align: openMenu.align,
      actions: next.source.getSnapshot(),
    });
  };

  const select = (id: string): WorkspaceMenuSelection => {
    const view = actionOf(snapshot.actions, id);
    if (view === undefined) return { kind: 'menu', workspaceId: null };
    if (isWorkspaceDelete(view)) {
      const workspaceId = snapshot.workspaceId;
      close();
      return { kind: 'delete', workspaceId };
    }
    const current = release();
    current?.select(id);
    current?.dispose();
    publish(CLOSED);
    return { kind: 'menu', workspaceId: null };
  };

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
    open,
    close,
    select,
  };
}
