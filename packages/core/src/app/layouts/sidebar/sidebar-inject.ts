import type {
  DshClientContext,
  DshContextMenus,
  DshContextMenuTarget,
  DshMenuPoint,
  DshObservable,
  DshRemoteAccess,
  DshShortcutEntry,
  PanelEntry,
  SessionId,
  WorkspaceId,
  WorkspaceView,
} from '@dsh-workbench/shared';
import type { WorkspaceMenuOpen } from './workspace/WorkspaceRowAction';
import { displayNameOf } from './workspace-state/workspace-name';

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
    openSessionMenu: (sessionId: string, displayTitle: string, point: DshMenuPoint, opener?: string): void => {
      const live = menus();
      if (live === undefined) return;
      const active = live.active.getSnapshot();
      if (active?.kind === 'session' && active.value.sessionId === sessionId) live.close();
      else {
        live.open(
          { kind: 'session', value: { sessionId: sessionId as SessionId, displayTitle } },
          point,
          opener === undefined ? undefined : { opener },
        );
      }
    },
    hooks: {
      sessionMenuTarget: menus()?.active ?? NO_MENU_TARGET,
      sessionMenuOpener: menus()?.opener ?? NO_MENU_OPENER,
    },
  };
}

export function workspaceMenuSeat(ctx: DshClientContext) {
  const menus = (): DshContextMenus | undefined => contextMenusOf(ctx);
  return {
    openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen): void => {
      const live = menus();
      if (live === undefined) return;
      const active = live.active.getSnapshot();
      if (
        open.mode === 'toggle' &&
        active?.kind === 'workspace' &&
        active.value.workspaceId === workspace.workspaceId
      ) {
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
        open.point,
      );
    },
    deleteWorkspace: async (workspaceId: string): Promise<boolean> => {
      try {
        await ctx.workspaces.delete(workspaceId as WorkspaceId);
        return true;
      } catch {
        return false;
      }
    },
    canDeleteWorkspace: (workspaceId: string): boolean => {
      const workspace = ctx.workspaces.list.getSnapshot().items.find((row) => row.workspaceId === workspaceId);
      if (workspace === undefined) return false;
      const access = remoteAccessOf(ctx);
      return access === undefined || access.source('workspace', workspaceId as WorkspaceId, 'workspace/delete').getSnapshot();
    },
    closeWorkspaceMenu: (): void => {
      menus()?.close();
    },
    deleteWorkspaceLabel: (): string => ctx.locale.bind('workspace')('delete.workspace'),
    hooks: { workspaceMenuTarget: menus()?.active ?? NO_MENU_TARGET },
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
