import type {
  DshClientContext,
  DshContextMenus,
  DshContextMenuTarget,
  DshObservable,
  DshRemoteAccess,
  DshShortcutEntry,
  PanelEntry,
  WorkspaceId,
  WorkspaceView,
} from '@dsh-workbench/shared';
import type { WorkspaceMenuOpen } from './workspace/WorkspaceRowAction';
import { createWorkspaceMenu } from './workspace-menu/workspace-menu';
import type { WorkspaceSnapshotSource } from '@/shared/api/workspace-snapshot';

const NO_MENU_TARGET: DshObservable<DshContextMenuTarget | null> = {
  getSnapshot: () => null,
  subscribe: () => () => undefined,
};

const NO_MENU_OPENER: DshObservable<string | null> = {
  getSnapshot: () => null,
  subscribe: () => () => undefined,
};

const NO_SHORTCUTS: DshObservable<readonly DshShortcutEntry[]> = {
  getSnapshot: () => [],
  subscribe: () => () => undefined,
};

export function readPanels(ctx: DshClientContext): PanelEntry[] {
  return ctx.slots
    .entriesOfSlot('sidebar.panellist')
    .map(({ options }) => ({
      id: options.id ?? options.key ?? '',
      order: options.order ?? 0,
      label: options.label ?? options.id ?? options.key ?? '',
    }))
    .sort((a, b) => a.order - b.order);
}

function contextMenusOf(ctx: DshClientContext): DshContextMenus | undefined {
  return ctx.get('contextMenus');
}

export function sessionMenuSeat(ctx: DshClientContext) {
  const menus = (): DshContextMenus | undefined => contextMenusOf(ctx);
  return {
    hooks: {
      sessionMenuTarget: menus()?.active ?? NO_MENU_TARGET,
      sessionMenuOpener: menus()?.opener ?? NO_MENU_OPENER,
    },
  };
}

function canDeleteWorkspaceOf(ctx: DshClientContext, workspace: WorkspaceView): boolean {
  const access = remoteAccessOf(ctx);
  return access === undefined || access.source('workspace', workspace.workspaceId as WorkspaceId, 'workspace/delete').getSnapshot();
}

export function workspaceMenuSeat(
  ctx: DshClientContext,
  snapshots: WorkspaceSnapshotSource = { workspaces: ctx.workspaces.list, environments: ctx.workspaces.environments },
) {
  const menus = (): DshContextMenus | undefined => contextMenusOf(ctx);
  const menu = createWorkspaceMenu({
    menus,
    document: typeof document === 'undefined' ? undefined : document,
    workspaceOf: (workspaceId) =>
      snapshots.workspaces.getSnapshot().items.find((row) => row.workspaceId === workspaceId),
    canDelete: (workspace) => canDeleteWorkspaceOf(ctx, workspace),
  });
  return {
    openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen): void => {
      menu.open(workspace, open);
    },
    markPointerInPicker: (): void => {
      menu.markPointerInPicker();
    },
    deleteWorkspace: async (workspaceId: string): Promise<boolean> => {
      try {
        await ctx.workspaces.delete(workspaceId as WorkspaceId);
        return true;
      } catch {
        return false;
      }
    },
    dismissWorkspaceDelete: (): void => {
      menu.dismissDelete();
    },
    hooks: { workspaceMenu: menu.state },
  };
}

export function shortcutSeat(ctx: DshClientContext) {
  return {
    hooks: { shortcuts: ctx.get('shortcuts')?.catalog ?? NO_SHORTCUTS },
  };
}

function remoteAccessOf(ctx: DshClientContext): DshRemoteAccess | undefined {
  const access: DshRemoteAccess | undefined = ctx.get('remoteAccess');
  return access;
}
