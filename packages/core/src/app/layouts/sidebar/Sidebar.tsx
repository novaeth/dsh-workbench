import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '@dsh-workbench/shared';
import type {
  DshContextMenuTarget,
  DshMenuPoint,
  DshShortcutEntry,
  DshUseContextMenu,
  EnvironmentView,
  PanelEntry,
  PanelInfo,
  RenderFactorySlot,
  RenderSlot,
  SessionStatusSnapshot,
  SessionsSnapshot,
  SnapshotSelectorHook,
  Translate,
  WorkspaceSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import { selectProject, selectedProjectId, subscribeProject } from '@/app/layouts/project-selection';
import { useBoardWorkspace } from '@/app/layouts/rightbar/shell/use-panels';
import {
  UNGROUPED_GROUP_ID,
  attentionSessionIdOf,
  currentSessionId,
  sessionRows,
  unassignedSessionIds,
  workspaceOfSession,
  type LongTaskPresence,
  type SessionSearch,
} from '@/modules/sessions';
import { firstSessionIdOf, openAddedProject, openPickedProject } from './session/session-pick';
import { SidebarHeader } from './SidebarHeader';
import { WorkspaceSection } from './workspace/WorkspaceSection';
import { useSidebarAttention, useLongTaskPresence } from './workspace-state/use-attention';
import { useSidebarSearch, type SidebarSearch } from './session/use-sidebar-search';
import { usePanelEntries } from './panel/use-panel-entries';
import { workspaceRecencyOf } from './workspace-state/workspace-recency';
import { cx } from '@dsh-workbench/shared';

import { PanelList } from './panel/PanelNav';
import { ProjectSwitcher } from './workspace/ProjectSwitcher';
import type { WorkspaceMenuOpen } from './workspace/WorkspaceRowAction';
import type { WorkspaceMenuState } from './workspace-menu/workspace-menu';
import { SessionList } from './session/SessionList';
import { RecentGroup } from './recent/RecentGroup';
import { useRecentSeats } from './recent/use-recent-seats';

export interface SidebarActions {
  listPanels: () => PanelEntry[];
  hasPanelActions: () => boolean;
  subscribePanels: (callback: () => void) => () => void;
  openWorkspaceMenu: (workspace: WorkspaceView, open: WorkspaceMenuOpen) => void;
  canDeleteWorkspace: (workspaceId: string) => boolean;
  deleteWorkspace: (workspaceId: string) => Promise<boolean>;
  closeWorkspaceMenu: () => void;
  openWorkspace: (workspaceId: string) => void;
  createWorkspace: (path: string) => Promise<{ workspaceId?: string } | undefined>;
  pickDirectory: () => Promise<string | null>;
  openSession: (sessionId: string) => void;
  startSession: (workspaceId?: string) => void;
  toggleSidebar: () => void;
  selectPanel: (panelId: string | null) => void;
  openSessionMenu: (sessionId: string, displayTitle: string, point: DshMenuPoint, opener?: string) => void;
}

export type SidebarProps = SidebarActions & {
  collapsed: boolean;
  useRemoteAccess?: (action: 'session/create') => boolean;
  renderSlot: RenderSlot;
  renderFactorySlot: RenderFactorySlot;
  t: Translate;
  useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>;
  useEnvironments: SnapshotSelectorHook<readonly EnvironmentView[]>;
  usePanelInfo: SnapshotSelectorHook<PanelInfo>;
  useSessions: SnapshotSelectorHook<SessionsSnapshot>;
  useSessionStatus: SnapshotSelectorHook<SessionStatusSnapshot>;
  useSessionMenuTarget: SnapshotSelectorHook<DshContextMenuTarget | null>;
  useSessionMenuOpener: SnapshotSelectorHook<string | null>;
  useWorkspaceMenu: SnapshotSelectorHook<WorkspaceMenuState>;
  useShortcuts: SnapshotSelectorHook<readonly DshShortcutEntry[]>;
  useContextMenu: DshUseContextMenu;
  searchSessions: SessionSearch;
};

function useWorkspaceAdd(input: {
  readonly createWorkspace: SidebarActions['createWorkspace'];
  readonly pickDirectory: SidebarActions['pickDirectory'];
  readonly onPicked: (workspaceId: string) => void;
  readonly onAdopted: (workspaceId: string) => void;
}) {
  const [stage, setStageState] = useState<'idle' | 'picking' | 'creating'>('idle');
  const [createFailed, setCreateFailed] = useState(false);
  const stageRef = useRef<'idle' | 'picking' | 'creating'>('idle');
  const setStage = (next: 'idle' | 'picking' | 'creating') => {
    stageRef.current = next;
    setStageState(next);
  };
  const createAt = async (path: string, onCreated: (workspaceId: string) => void): Promise<boolean> => {
    setStage('creating');
    setCreateFailed(false);
    try {
      const view = await input.createWorkspace(path);
      if (view?.workspaceId === undefined) {
        setCreateFailed(true);
        return false;
      }
      onCreated(view.workspaceId);
      return true;
    } catch (error) {
      console.warn('[dsh-workbench] 工作区添加失败', error);
      setCreateFailed(true);
      return false;
    } finally {
      setStage('idle');
    }
  };
  const adoptWorkspace = async (path: string): Promise<boolean> => {
    if (path === '' || stageRef.current !== 'idle') return false;
    return createAt(path, input.onAdopted);
  };
  const pickAndAdd = async (): Promise<void> => {
    try {
      const path = await input.pickDirectory();
      if (path === null || path === '') {
        setStage('idle');
        return;
      }
      await createAt(path, input.onPicked);
    } catch (error) {
      console.warn('[dsh-workbench] 目录选择失败', error);
      setStage('idle');
    }
  };
  const addProject = () => {
    if (stageRef.current !== 'idle') return;
    setStage('picking');
    setCreateFailed(false);
    void pickAndAdd();
  };
  return { creating: stage === 'creating', busy: stage !== 'idle', createFailed, adoptWorkspace, addProject };
}

function useProjectOpen(input: {
  readonly items: WorkspaceSnapshot['items'];
  readonly sessions: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly longTasks: LongTaskPresence;
  readonly search: SidebarSearch;
  readonly openSession: SidebarActions['openSession'];
  readonly startSession: SidebarActions['startSession'];
  readonly ungroupedWorkspace: WorkspaceView;
  readonly onSelected: (workspaceId: string) => void;
}) {
  const pickProject = (workspaceId: string) => {
    if (workspaceId === UNGROUPED_GROUP_ID) {
      input.search.onClose();
      const picked =
        attentionSessionIdOf({
          workspace: input.ungroupedWorkspace,
          sessions: input.sessions,
          statusById: input.statusById,
          archivedIds: input.archivedIds,
          longTasks: input.longTasks,
        }) ?? firstSessionIdOf(input.ungroupedWorkspace, input.sessions, input.archivedIds);
      if (picked !== null) input.openSession(picked);
      return;
    }
    input.onSelected(workspaceId);
    openPickedProject({
      workspaceId,
      items: input.items,
      sessions: input.sessions,
      statusById: input.statusById,
      archivedIds: input.archivedIds,
      longTasks: input.longTasks,
      openSession: input.openSession,
      startSession: input.startSession,
    });
  };
  const openAdopted = (workspaceId: string) => {
    openAddedProject({
      workspaceId,
      onSelected: input.onSelected,
      startSession: input.startSession,
    });
  };
  return { pickProject, openAdopted };
}

function useSidebarState(props: SidebarProps) {
  const { useWorkspaces, usePanelInfo } = props;
  const canCreateSession = (props.useRemoteAccess ?? (() => true))('session/create');
  const newShortcut = props.useShortcuts((rows) => rows.find((row) => row.id === 'session.new'));
  const toggleShortcut = props.useShortcuts((rows) => rows.find((row) => row.id === 'sidebar.left.toggle'));
  const items = useWorkspaces((state) => state.items);
  const workspacePhase = useWorkspaces((state) => state.phase);
  const archived = useWorkspaces((state) => state.archivedSessionIds);
  const pinnedIds = useWorkspaces((state) => state.pinnedSessionIds);
  const activePanelId = usePanelInfo((state) => state.activePanelId);
  const sessions = props.useSessions((state) => state);
  const statusById = props.useSessionStatus((state) => state);
  const environments = props.useEnvironments((state) => state);
  const board = useBoardWorkspace(
    { items, archivedSessionIds: archived, pinnedSessionIds: pinnedIds, phase: workspacePhase },
    sessions,
    environments,
    activePanelId !== null,
  );
  const [storedId, setStoredId] = useState(() => selectedProjectId());
  const [panelEntries, hasPanelActions] = usePanelEntries(props);
  useEffect(() => subscribeProject(() => setStoredId(selectedProjectId())), []);
  const longTasks = useLongTaskPresence();
  const { current, archivedIds: archivedSet, attention } = useSidebarAttention({
    items,
    sessions,
    environments,
    statusById,
    archived,
    storedId,
    panelActive: activePanelId !== null,
  });
  const currentRowId = currentSessionId(sessions, activePanelId !== null);
  const pendingRead = workspacePhase === 'pending' || sessions.phase === 'pending';
  const ungroupedIds = useMemo(
    () => unassignedSessionIds(items, Object.keys(sessions.byId)),
    [items, sessions],
  );
  const hasUngrouped = useMemo(
    () => sessionRows(ungroupedIds, sessions, archivedSet, currentRowId).length > 0,
    [ungroupedIds, sessions, archivedSet, currentRowId],
  );
  const ungroupedWorkspace = useMemo<WorkspaceView>(
    () => ({
      workspaceId: UNGROUPED_GROUP_ID,
      defaultEnvironmentId: '',
      path: '',
      title: '',
      sessionIds: ungroupedIds,
      createdAt: '',
      updatedAt: '',
    }),
    [ungroupedIds],
  );
  const currentIsUngrouped = currentRowId !== undefined && workspaceOfSession(items, currentRowId) === null;
  const displayUngrouped = currentIsUngrouped && hasUngrouped;
  const listWorkspaces = useMemo(
    () => (ungroupedIds.length > 0 ? [...items, ungroupedWorkspace] : items),
    [items, ungroupedIds, ungroupedWorkspace],
  );
  const recentSeats = useRecentSeats();
  const search = useSidebarSearch(props.openSession);
  const recency = useMemo(() => workspaceRecencyOf({ items, sessions, archivedIds: archivedSet }), [items, sessions, archivedSet]);
  const { pickProject, openAdopted } = useProjectOpen({
    items, sessions, statusById, archivedIds: archivedSet, longTasks, search,
    openSession: props.openSession,
    startSession: props.startSession,
    ungroupedWorkspace,
    onSelected: (workspaceId) => {
      search.onClose();
      setStoredId(workspaceId);
      selectProject(workspaceId);
    },
  });
  const { creating, busy, createFailed, adoptWorkspace, addProject } = useWorkspaceAdd({
    createWorkspace: props.createWorkspace,
    pickDirectory: props.pickDirectory,
    onPicked: pickProject,
    onAdopted: openAdopted,
  });
  return {
    session: {
      canCreateSession, newShortcut, toggleShortcut, search, recentSeats, recency, current,
      pickProject, creating, busy, createFailed, adoptWorkspace, addProject,
    },
    shell: {
      items, archived, pinnedIds, activePanelId, sessions, statusById, environments, board,
      panelEntries, hasPanelActions, longTasks, archivedSet, attention,
      displayUngrouped, ungroupedWorkspace, listWorkspaces, hasUngrouped,
      switcherLoading: pendingRead,
    },
  };
}

export function Sidebar(props: SidebarProps) {
  const { collapsed, renderSlot, renderFactorySlot, t } = props;
  const { session, shell } = useSidebarState(props);
  const {
    canCreateSession, newShortcut, toggleShortcut, search, recentSeats, recency, current,
    pickProject, creating, busy, createFailed, adoptWorkspace, addProject,
  } = session;
  const {
    items, archived, pinnedIds, activePanelId, sessions, statusById, environments, board,
    panelEntries, hasPanelActions, longTasks, archivedSet, attention,
    displayUngrouped, ungroupedWorkspace, listWorkspaces, hasUngrouped,
    switcherLoading,
  } = shell;
  const wide = !collapsed;

  return (
    <div className={cx('wb-root', collapsed && 'wb-collapsed')} data-wb-where={board.path ?? undefined}>
      <SidebarHeader
        collapsed={collapsed}
        wide={wide}
        attention={attention.overall}
        t={t}
        toggleShortcut={toggleShortcut}
        renderSlot={renderSlot}
        onToggle={props.toggleSidebar}
        onSelectPanel={props.selectPanel}
      />

      <PanelList
        entries={panelEntries}
        hasActions={hasPanelActions}
        activePanelId={activePanelId}
        wide={wide}
        onSelect={props.selectPanel}
        renderSlot={renderSlot}
        renderFactorySlot={renderFactorySlot}
        t={t}
      />

      {wide ? (
        <RecentGroup
          workspaces={items} sessions={sessions} statusById={statusById}
          archivedIds={archivedSet} orderIds={recentSeats.order} orderLoaded={recentSeats.loaded} pinnedIds={pinnedIds} longTasks={longTasks}
          panelActive={activePanelId !== null}
          openSession={search.openResult} openSessionMenu={props.openSessionMenu}
          useContextMenu={props.useContextMenu} useSessionMenuTarget={props.useSessionMenuTarget}
          useSessionMenuOpener={props.useSessionMenuOpener}
          renderSlot={renderSlot} t={t}
        />
      ) : null}

      <WorkspaceSection
        t={t}
        wide={wide}
        search={search}
        canCreateSession={canCreateSession && !displayUngrouped}
        loading={switcherLoading}
        newShortcut={newShortcut}
        busy={busy}
        addWorkspace={adoptWorkspace}
        renderSlot={renderSlot}
        onNewSession={() => props.startSession(current?.workspaceId)}
        switcher={(
          <ProjectSwitcher
            items={items}
            current={current}
            attention={attention}
            recency={recency}
            environments={environments}
            compact={!wide}
            embedded={wide}
            loading={switcherLoading}
            ungrouped={{
              id: UNGROUPED_GROUP_ID,
              label: t('session.group.ungrouped'),
              present: hasUngrouped || displayUngrouped,
              active: displayUngrouped,
            }}
            onPick={pickProject}
            onAdd={addProject}
            openWorkspaceMenu={props.openWorkspaceMenu}
            canDeleteWorkspace={props.canDeleteWorkspace}
            deleteWorkspace={props.deleteWorkspace}
            closeWorkspaceMenu={props.closeWorkspaceMenu}
            useWorkspaceMenu={props.useWorkspaceMenu}
            t={t}
          />
        )}
      />
      {wide && creating ? (
        <p className="wb-workspaceBusy" role="status">
          <Spinner size={12} />{t('project.add.busy')}
        </p>
      ) : null}
      {wide && createFailed ? <p className="wb-workspaceError">{t('project.add.failed')}</p> : null}
      <div className="wb-regionArea">
        {wide ? (
          <SessionList
            workspace={displayUngrouped ? ungroupedWorkspace : current} workspaces={listWorkspaces} pinnedIds={pinnedIds}
            archived={archived} panelActive={activePanelId !== null} pending={switcherLoading}
            longTasks={longTasks} query={search.query}
            searchSessions={props.searchSessions} useSessions={props.useSessions}
            useSessionStatus={props.useSessionStatus} onOpen={props.openSession}
            onOpenSearchResult={search.openResult} openSessionMenu={props.openSessionMenu}
            useContextMenu={props.useContextMenu} useSessionMenuTarget={props.useSessionMenuTarget}
            renderSlot={renderSlot} t={t}
          />
        ) : null}
      </div>

      <div className="wb-footArea">
        <div className="wb-footerActions">{renderSlot('sidebar.footer.action', { wide })}</div>
        <div className="wb-settingsArea">{renderSlot('sidebar.settings', { wide })}</div>
      </div>
    </div>
  );
}
