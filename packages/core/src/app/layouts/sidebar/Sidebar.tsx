import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '@dsh-workbench/shared';
import type {
  DshContextMenuTarget,
  DshMenuPoint,
  DshUseContextMenu,
  PanelEntry,
  PanelInfo,
  RenderFactorySlot,
  RenderSlot,
  SessionStatusSnapshot,
  SessionsSnapshot,
  SnapshotSelectorHook,
  Translate,
  WorkspaceSnapshot,
} from '@dsh-workbench/shared';
import { selectProject, selectedProjectId, subscribeProject } from '@/app/layouts/project-selection';
import { useBoardWorkspace } from '@/app/layouts/rightbar/shell/use-panels';
import type { SessionSearch } from '@/modules/sessions';
import { openNewSession, openPickedProject } from './session/session-pick';
import { SidebarHeader } from './SidebarHeader';
import { WorkspaceSection } from './workspace/WorkspaceSection';
import { useSidebarAttention, useLongTaskPresence } from './workspace-state/use-attention';
import { useSidebarSearch } from './session/use-sidebar-search';
import { usePanelEntries } from './panel/use-panel-entries';
import { workspaceRecencyOf } from './workspace-state/workspace-recency';
import { cx } from '@dsh-workbench/shared';

import { PanelList } from './panel/PanelNav';
import { usePlatform } from '@/shared/hooks/runtime/use-platform';
import { ProjectSwitcher } from './workspace/ProjectSwitcher';
import { SessionList } from './session/SessionList';
import { RecentGroup } from './recent/RecentGroup';

export interface SidebarActions {
  listPanels: () => PanelEntry[];
  hasPanelActions: () => boolean;
  subscribePanels: (callback: () => void) => () => void;
  renameWorkspace: (workspaceId: string, title: string) => Promise<boolean>;
  deleteWorkspace: (workspaceId: string) => Promise<boolean>;
  revealWorkspace: (path: string) => void;
  openWorkspace: (workspaceId: string) => void;
  createWorkspace: (path: string) => Promise<{ workspaceId?: string } | undefined>;
  pickDirectory: () => Promise<string | null>;
  openSession: (sessionId: string) => void;
  startSession: (workspaceId: string) => void;
  toggleSidebar: () => void;
  selectPanel: (panelId: string | null) => void;
  openSessionMenu: (sessionId: string, displayTitle: string, point: DshMenuPoint) => void;
}

export type SidebarProps = SidebarActions & {
  collapsed: boolean;
  useRemoteAccess?: (action: 'session/create') => boolean;
  renderSlot: RenderSlot;
  renderFactorySlot: RenderFactorySlot;
  t: Translate;
  useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>;
  usePanelInfo: SnapshotSelectorHook<PanelInfo>;
  useSessions: SnapshotSelectorHook<SessionsSnapshot>;
  useSessionStatus: SnapshotSelectorHook<SessionStatusSnapshot>;
  useSessionMenuTarget: SnapshotSelectorHook<DshContextMenuTarget | null>;
  useContextMenu: DshUseContextMenu;
  searchSessions: SessionSearch;
};

function addWorkspace(input: {
  readonly add: SidebarActions['pickDirectory'];
  readonly create: SidebarActions['createWorkspace'];
  readonly onBusy: (busy: boolean) => void;
  readonly onFailed: (failed: boolean) => void;
  readonly onCreated: (workspaceId: string) => void;
}): void {
  void input
    .add()
    .catch(() => null)
    .then((path) => {
      if (path === null || path === '') return;
      input.onBusy(true);
      input.onFailed(false);
      void input
        .create(path)
        .catch(() => undefined)
        .then((view) => {
          input.onBusy(false);
          if (view?.workspaceId === undefined) {
            input.onFailed(true);
            return;
          }
          input.onCreated(view.workspaceId);
        });
    });
}

function useWorkspaceAdd(input: {
  readonly createWorkspace: SidebarActions['createWorkspace'];
  readonly pickDirectory: SidebarActions['pickDirectory'];
  readonly onCreated: (workspaceId: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const creatingRef = useRef(false);
  const setBusy = (busy: boolean) => {
    creatingRef.current = busy;
    setCreating(busy);
  };
  const adoptWorkspace = async (path: string): Promise<boolean> => {
    if (path === '' || creatingRef.current) return false;
    setBusy(true);
    setCreateFailed(false);
    try {
      const view = await input.createWorkspace(path);
      if (view?.workspaceId === undefined) {
        setCreateFailed(true);
        return false;
      }
      input.onCreated(view.workspaceId);
      return true;
    } catch (error) {
      console.warn('[dsh-workbench] 工作区添加失败', error);
      setCreateFailed(true);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const addProject = () => {
    addWorkspace({
      add: input.pickDirectory,
      create: input.createWorkspace,
      onBusy: setBusy,
      onFailed: setCreateFailed,
      onCreated: input.onCreated,
    });
  };
  return { creating, createFailed, adoptWorkspace, addProject };
}

export function Sidebar(props: SidebarProps) {
  const { collapsed, renderSlot, renderFactorySlot, t, useWorkspaces, usePanelInfo } = props;
  const platform = usePlatform();
  const canCreateSession = (props.useRemoteAccess ?? (() => true))('session/create');

  const items = useWorkspaces((state) => state.items);
  const archived = useWorkspaces((state) => state.archivedSessionIds);
  const pinnedIds = useWorkspaces((state) => state.pinnedSessionIds);
  const activePanelId = usePanelInfo((state) => state.activePanelId);
  const sessions = props.useSessions((state) => state);
  const statusById = props.useSessionStatus((state) => state);
  const board = useBoardWorkspace({ items, archivedSessionIds: archived, pinnedSessionIds: pinnedIds }, sessions);

  const [storedId, setStoredId] = useState(() => selectedProjectId());
  const [panelEntries, hasPanelActions] = usePanelEntries(props);

  useEffect(() => subscribeProject(() => setStoredId(selectedProjectId())), []);

  const longTasks = useLongTaskPresence();

  const { current, archivedIds: archivedSet, attention } = useSidebarAttention({
    items,
    sessions,
    statusById,
    archived,
    storedId,
    panelActive: activePanelId !== null,
  });

  const search = useSidebarSearch(props.openSession);

  const recency = useMemo(
    () => workspaceRecencyOf({ items, sessions, archivedIds: archivedSet }),
    [items, sessions, archivedSet],
  );

  const pickProject = (workspaceId: string) => {
    search.onClose();
    setStoredId(workspaceId);
    selectProject(workspaceId);
    const { openSession, startSession } = props;
    openPickedProject({ workspaceId, items, sessions, statusById, archivedIds: archivedSet, longTasks, openSession, startSession });
  };

  const { creating, createFailed, adoptWorkspace, addProject } = useWorkspaceAdd({
    createWorkspace: props.createWorkspace,
    pickDirectory: props.pickDirectory,
    onCreated: pickProject,
  });

  const wide = !collapsed;

  return (
    <div className={cx('wb-root', collapsed && 'wb-collapsed')} data-wb-where={board.path ?? undefined}>
      <SidebarHeader
        collapsed={collapsed}
        wide={wide}
        attention={attention.overall}
        t={t}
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
          archivedIds={archivedSet} pinnedIds={pinnedIds} longTasks={longTasks}
          panelActive={activePanelId !== null}
          openSession={search.openResult} openSessionMenu={props.openSessionMenu}
          useContextMenu={props.useContextMenu} useSessionMenuTarget={props.useSessionMenuTarget}
          renderSlot={renderSlot} t={t}
        />
      ) : null}

      <WorkspaceSection
        t={t}
        wide={wide}
        search={search}
        canCreateSession={canCreateSession}
        busy={creating}
        addWorkspace={adoptWorkspace}
        renderSlot={renderSlot}
        onNewSession={() => {
          const { openSession, startSession } = props;
          openNewSession({ workspace: current, sessions, archivedIds: archivedSet, openSession, startSession });
        }}
      />
      <ProjectSwitcher
        items={items}
        current={current}
        attention={attention}
        recency={recency}
        compact={!wide}
        onPick={pickProject}
        onAdd={addProject}
        onAlias={props.renameWorkspace}
        onDelete={props.deleteWorkspace}
        onReveal={props.revealWorkspace}
        fileManager={platform.host?.capabilities.fileManager ?? 'none'}
        t={t}
      />
      {wide && creating ? (
        <p className="wb-workspaceBusy" role="status">
          <Spinner size={12} />
          {t('project.add.busy')}
        </p>
      ) : null}
      {wide && createFailed ? <p className="wb-workspaceError">{t('project.add.failed')}</p> : null}
      <div className="wb-regionArea">
        {wide ? (
          <SessionList
            workspace={current} workspaces={items} pinnedIds={pinnedIds}
            archived={archived} panelActive={activePanelId !== null}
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
