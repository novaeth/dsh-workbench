import { createElement as h, useMemo } from 'react';
import { Spinner } from '@dsh-workbench/shared';
import type {
  DshUseContextMenu,
  EnvironmentView,
  PanelInfo,
  RenderFactorySlot,
  RenderSlot,
  SessionStatusSnapshot,
  SessionsSnapshot,
  SnapshotSelectorHook,
  Translate,
  WorkspaceSnapshot,
} from '@dsh-workbench/shared';
import { useCurrentContext } from '@/app/layouts/current-context';
import {
  UNGROUPED_GROUP_ID,
  UNGROUPED_LABEL_KEY,
  sessionGroupSceneOf,
  workspaceSortRecencyOf,
} from '@/modules/sessions';
import { useWorkspaceIntake } from './workspace-state/workspace-intake';
import { SidebarHeader } from './header/SidebarHeader';
import { WorkspaceSection } from './workspace/WorkspaceSection';
import { useSidebarAttention, useLongTaskPresence } from './workspace-state/use-attention';
import { useSidebarSearch } from './search/use-sidebar-search';
import { usePanelEntries } from './panel/use-panel-entries';
import { cx } from '@dsh-workbench/shared';
import styles from './Sidebar.module.css';

import { PanelList } from './panel/PanelNav';
import { ProjectSwitcher } from './workspace/ProjectSwitcher';
import { WorkspaceInstallationDialog } from './workspace/WorkspaceInstallationDialog';
import { SessionList } from './session/SessionList';
import { RecentGroup } from './recent/RecentGroup';
import { useRecentSeats } from './recent/use-recent-seats';
import type { SidebarController } from './sidebar-controller';

export type SidebarProps = {
  collapsed: boolean;
  useRemoteAccess?: (action: 'session/create') => boolean;
  renderSlot: RenderSlot;
  renderFactorySlot: RenderFactorySlot;
  t: Translate;
  useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>;
  useWorkbenchWorkspaces?: SnapshotSelectorHook<WorkspaceSnapshot> | undefined;
  useEnvironments: SnapshotSelectorHook<readonly EnvironmentView[]>;
  usePanelInfo: SnapshotSelectorHook<PanelInfo>;
  useSessions: SnapshotSelectorHook<SessionsSnapshot>;
  useSessionStatus: SnapshotSelectorHook<SessionStatusSnapshot>;
  useContextMenu: DshUseContextMenu;
  sidebar: SidebarController;
};

function useSidebarState(props: SidebarProps) {
  const { usePanelInfo, sidebar } = props;
  const useWorkspaces = props.useWorkbenchWorkspaces ?? props.useWorkspaces;
  const canCreateSession = (props.useRemoteAccess ?? (() => true))('session/create');
  const newShortcut = sidebar.useShortcuts((rows) => rows.find((row) => row.id === 'session.new'));
  const searchShortcut = sidebar.useShortcuts((rows) => rows.find((row) => row.id === 'session.search'));
  const toggleShortcut = sidebar.useShortcuts((rows) => rows.find((row) => row.id === 'sidebar.left.toggle'));
  const items = useWorkspaces((state) => state.items);
  const workspacePhase = useWorkspaces((state) => state.phase);
  const archived = useWorkspaces((state) => state.archivedSessionIds);
  const pinnedIds = useWorkspaces((state) => state.pinnedSessionIds);
  const activePanelId = usePanelInfo((state) => state.activePanelId);
  const sessions = props.useSessions((state) => state);
  const statusById = props.useSessionStatus((state) => state);
  const environments = props.useEnvironments((state) => state);
  const workspaces = useMemo(
    () => ({ items, archivedSessionIds: archived, pinnedSessionIds: pinnedIds, phase: workspacePhase }),
    [items, archived, pinnedIds, workspacePhase],
  );
  const context = useCurrentContext({ workspaces, sessions, environments });
  const [panelEntries, hasPanelActions] = usePanelEntries(sidebar);
  const longTasks = useLongTaskPresence();
  const { archivedIds: archivedSet, attention } = useSidebarAttention({
    items,
    sessions,
    current: context.workspace,
    statusById,
    archived,
  });
  const pendingRead = workspacePhase === 'pending' || sessions.phase === 'pending';
  const groupScene = useMemo(
    () => sessionGroupSceneOf({ workspaces: items, sessions, archivedIds: archivedSet }),
    [items, sessions, archivedSet],
  );
  const { ungroupedWorkspace, hasUngrouped, displayUngrouped, listWorkspaces } = groupScene;
  const recentSeats = useRecentSeats();
  const search = useSidebarSearch(sidebar.openSession);
  const recency = useMemo(() => workspaceSortRecencyOf({ items, sessions, archivedIds: archivedSet }), [items, sessions, archivedSet]);
  const {
    creating, busy, createFailed, installationPrompt, pickProject, adoptWorkspace, addProject,
    acceptInstallationDirectory, chooseAnotherDirectory, cancelInstallationDirectory,
  } = useWorkspaceIntake({
    items,
    sessions,
    statusById,
    archivedIds: archivedSet,
    engaged: recentSeats.engaged,
    longTasks,
    ungroupedWorkspace,
    closeSearch: search.onClose,
    createWorkspace: sidebar.createWorkspace,
    pickDirectory: sidebar.pickDirectory,
    openSession: sidebar.openSession,
    startSession: sidebar.startSession,
  });
  return {
    session: {
      canCreateSession, newShortcut, searchShortcut, toggleShortcut, search, recentSeats, recency, current: context.workspace,
      pickProject, creating, busy, createFailed, installationPrompt, adoptWorkspace, addProject,
      acceptInstallationDirectory, chooseAnotherDirectory, cancelInstallationDirectory,
    },
    shell: {
      items, archived, pinnedIds, activePanelId, sessions, statusById, environments, context,
      panelEntries, hasPanelActions, longTasks, archivedSet, attention,
      displayUngrouped, ungroupedWorkspace, listWorkspaces, hasUngrouped,
      switcherLoading: pendingRead,
    },
  };
}

export function Sidebar(props: SidebarProps) {
  const { collapsed, renderSlot, renderFactorySlot, t, sidebar } = props;
  const { session, shell } = useSidebarState(props);
  const {
    canCreateSession, newShortcut, searchShortcut, toggleShortcut, search, recentSeats, recency, current,
    pickProject, creating, busy, createFailed, installationPrompt, adoptWorkspace, addProject,
    acceptInstallationDirectory, chooseAnotherDirectory, cancelInstallationDirectory,
  } = session;
  const {
    items, archived, pinnedIds, activePanelId, sessions, statusById, environments, context,
    panelEntries, hasPanelActions, longTasks, archivedSet, attention,
    displayUngrouped, ungroupedWorkspace, listWorkspaces, hasUngrouped,
    switcherLoading,
  } = shell;
  const wide = !collapsed;

  return (
    <div
      className={cx('wb-root', styles.root, collapsed && styles.collapsed)}
      data-wb-root=""
      data-wb-collapsed={collapsed ? 'true' : 'false'}
      data-wb-where={context.root ?? undefined}
    >
      <SidebarHeader
        collapsed={collapsed}
        wide={wide}
        attention={attention.overall}
        t={t}
        toggleShortcut={toggleShortcut}
        renderSlot={renderSlot}
        onToggle={sidebar.toggleSidebar}
        onSelectPanel={sidebar.selectPanel}
      />

      <PanelList
        entries={panelEntries}
        hasActions={hasPanelActions}
        activePanelId={activePanelId}
        wide={wide}
        onSelect={sidebar.selectPanel}
        renderSlot={renderSlot}
        renderFactorySlot={renderFactorySlot}
        t={t}
      />

      {wide ? (
        <RecentGroup
          workspaces={items} sessions={sessions} statusById={statusById}
          archivedIds={archivedSet} orderIds={recentSeats.order} orderRows={recentSeats.rows} orderLoaded={recentSeats.loaded} pinnedIds={pinnedIds} engaged={recentSeats.engaged} longTasks={longTasks}
          panelActive={activePanelId !== null}
          openSession={search.openResult}
          useContextMenu={props.useContextMenu} useSessionMenuTarget={sidebar.useSessionMenuTarget}
          useSessionMenuOpener={sidebar.useSessionMenuOpener}
          renderSlot={renderSlot} renderFactorySlot={renderFactorySlot} t={t}
        />
      ) : null}

      <WorkspaceSection
        t={t}
        wide={wide}
        search={search}
        canCreateSession={canCreateSession && !displayUngrouped}
        loading={switcherLoading}
        newShortcut={newShortcut}
        searchShortcut={searchShortcut}
        onRailSearch={() => {
          search.onOpen();
          sidebar.toggleSidebar();
        }}
        busy={busy}
        addWorkspace={adoptWorkspace}
        renderSlot={renderSlot}
        onNewSession={() => sidebar.startSession(current?.workspaceId)}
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
              label: t(UNGROUPED_LABEL_KEY),
              present: hasUngrouped || displayUngrouped,
              active: displayUngrouped,
            }}
            onPick={pickProject}
            onAdd={addProject}
            openWorkspaceMenu={sidebar.openWorkspaceMenu}
            markPointerInPicker={sidebar.markPointerInPicker}
            deleteWorkspace={sidebar.deleteWorkspace}
            dismissWorkspaceDelete={sidebar.dismissWorkspaceDelete}
            useWorkspaceMenu={sidebar.useWorkspaceMenu}
            t={t}
          />
        )}
      />
      {wide && creating ? (
        <p className={styles.workspaceBusy} role="status">
          <Spinner size={12} />{t('project.add.busy')}
        </p>
      ) : null}
      {wide && createFailed ? <p className={styles.workspaceError}>{t('project.add.failed')}</p> : null}
      <div className={styles.regionArea}>
        {wide ? (
          <SessionList
            workspace={displayUngrouped ? ungroupedWorkspace : current} workspaces={listWorkspaces} pinnedIds={pinnedIds}
            archived={archived} engaged={recentSeats.engaged} panelActive={activePanelId !== null} pending={switcherLoading}
            longTasks={longTasks} query={search.query}
            searchSessions={sidebar.searchSessions} useSessions={props.useSessions}
            useSessionStatus={props.useSessionStatus} onOpen={sidebar.openSession}
            onOpenSearchResult={search.openResult}
            useContextMenu={props.useContextMenu} useSessionMenuTarget={sidebar.useSessionMenuTarget}
            renderSlot={renderSlot} renderFactorySlot={renderFactorySlot} t={t}
          />
        ) : null}
      </div>

      <div className={styles.footArea}>
        <div className={styles.footerActions}>{renderSlot('sidebar.footer.action', { wide })}</div>
        <div className={styles.settingsArea}>{renderSlot('sidebar.settings', { wide })}</div>
      </div>
      {installationPrompt !== null ? (
        <WorkspaceInstallationDialog
          t={t}
          onAccept={acceptInstallationDirectory}
          onChooseAgain={chooseAnotherDirectory}
          onCancel={cancelInstallationDirectory}
        />
      ) : null}
    </div>
  );
}
