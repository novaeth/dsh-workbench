import { useSyncExternalStore } from 'react';
import type {
  DshClientContext,
  DshContextMenuTarget,
  DshObservable,
  DshShortcutEntry,
  MainPanelId,
  PanelEntry,
  SessionId,
  SessionTarget,
  SnapshotSelectorHook,
  WorkspaceId,
  WorkspaceView,
} from '@dsh-workbench/shared';
import type { SessionSearch } from '@/modules/sessions';
import type { WorkspaceSnapshotSource } from '@/shared/api/workspace-snapshot';
import type { WorkspaceMenuOpen } from './workspace/WorkspaceRowAction';
import { createWorkspaceMenu, type WorkspaceMenuState } from './workspace-menu/workspace-menu';
import { startSessionOf } from './workspace-state/start-session';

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

export interface SidebarController {
  readonly useSessionMenuTarget: SnapshotSelectorHook<DshContextMenuTarget | null>;
  readonly useSessionMenuOpener: SnapshotSelectorHook<string | null>;
  readonly useWorkspaceMenu: SnapshotSelectorHook<WorkspaceMenuState>;
  readonly useShortcuts: SnapshotSelectorHook<readonly DshShortcutEntry[]>;
  readonly listPanels: () => PanelEntry[];
  readonly hasPanelActions: () => boolean;
  readonly subscribePanels: (callback: () => void) => () => void;
  readonly openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void;
  readonly markPointerInPicker: () => void;
  readonly deleteWorkspace: (workspaceId: string) => Promise<boolean>;
  readonly dismissWorkspaceDelete: () => void;
  readonly createWorkspace: (path: string) => Promise<{ workspaceId?: string } | undefined>;
  readonly pickDirectory: () => Promise<string | null>;
  readonly openSession: (sessionId: string) => void;
  readonly startSession: (workspaceId?: string) => void;
  readonly toggleSidebar: () => void;
  readonly selectPanel: (panelId: string | null) => void;
  readonly searchSessions: SessionSearch;
}

function selectorHookOf<T>(source: DshObservable<T>): SnapshotSelectorHook<T> {
  const subscribe = (onChange: () => void): (() => void) => source.subscribe(onChange);
  const read = <S>(select: (snapshot: T) => S): S => select(source.getSnapshot());
  return <S>(select: (snapshot: T) => S): S => useSyncExternalStore(subscribe, () => read(select), () => read(select));
}

function readPanels(ctx: DshClientContext): PanelEntry[] {
  return ctx.slots
    .entriesOfSlot('sidebar.panellist')
    .map(({ options }) => ({
      id: options.id ?? options.key ?? '',
      order: options.order ?? 0,
      label: options.label ?? options.id ?? options.key ?? '',
    }))
    .sort((a, b) => a.order - b.order);
}

function canDeleteWorkspaceOf(ctx: DshClientContext, workspace: WorkspaceView): boolean {
  const access = ctx.get('remoteAccess');
  return access === undefined || access.source('workspace', workspace.workspaceId as WorkspaceId, 'workspace/delete').getSnapshot();
}

function searchSessionsOf(ctx: DshClientContext): SessionSearch {
  return (request, signal) => {
    const sessions = ctx.get('sessions');
    if (sessions === undefined) throw new Error('sessions service unavailable');
    return sessions.searchStream(
      {
        query: request.query,
        ...(request.archived === undefined ? {} : { archived: request.archived }),
        ...(request.expanded === undefined ? {} : { expanded: request.expanded }),
        ...(request.seen === undefined ? {} : { seen: request.seen as readonly SessionId[] }),
        ...(request.continuation === undefined ? {} : { continuation: request.continuation }),
      },
      signal,
    );
  };
}

function workspaceMenuOf(ctx: DshClientContext, snapshots: WorkspaceSnapshotSource) {
  return createWorkspaceMenu({
    menus: () => ctx.get('contextMenus'),
    document: typeof document === 'undefined' ? undefined : document,
    workspaceOf: (workspaceId) =>
      snapshots.workspaces.getSnapshot().items.find((row) => row.workspaceId === workspaceId),
    canDelete: (workspace) => canDeleteWorkspaceOf(ctx, workspace),
  });
}

export function createSidebarController(
  ctx: DshClientContext,
  snapshots: WorkspaceSnapshotSource,
): SidebarController {
  const menus = () => ctx.get('contextMenus');
  const menu = workspaceMenuOf(ctx, snapshots);
  const startSession = startSessionOf(ctx, snapshots);

  return {
    useSessionMenuTarget: selectorHookOf(menus()?.active ?? NO_MENU_TARGET),
    useSessionMenuOpener: selectorHookOf(menus()?.opener ?? NO_MENU_OPENER),
    useWorkspaceMenu: selectorHookOf(menu.state),
    useShortcuts: selectorHookOf(ctx.get('shortcuts')?.catalog ?? NO_SHORTCUTS),
    listPanels: () => readPanels(ctx),
    hasPanelActions: () => ctx.slots.entriesOfSlot('sidebar.panellist.actions').length > 0,
    subscribePanels: (callback: () => void) => {
      const offPanels = ctx.slots.subscribe('sidebar.panellist', callback);
      const offActions = ctx.slots.subscribe('sidebar.panellist.actions', callback);
      return () => {
        offPanels();
        offActions();
      };
    },
    openWorkspaceMenu: (workspace, open) => menu.open(workspace, open),
    markPointerInPicker: () => menu.markPointerInPicker(),
    deleteWorkspace: async (workspaceId) => {
      try {
        await ctx.workspaces.delete(workspaceId as WorkspaceId);
        return true;
      } catch {
        return false;
      }
    },
    dismissWorkspaceDelete: () => menu.dismissDelete(),
    createWorkspace: (path) => ctx.workspaces.create({ path }),
    pickDirectory: () => ctx.uiWorkspace.pickDirectory(),
    openSession: (sessionId) => ctx.uiWorkspace.openSession(sessionId as SessionTarget),
    startSession: (workspaceId) => startSession(workspaceId),
    toggleSidebar: () => ctx.layout.toggleSidebar(),
    selectPanel: (panelId) => ctx.layout.selectPanel(panelId as MainPanelId | null),
    searchSessions: searchSessionsOf(ctx),
  };
}