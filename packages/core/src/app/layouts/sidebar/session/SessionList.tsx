import { Fragment, createElement as h, useEffect, useMemo, useRef } from 'react';
import {
  cx,
  type DshContextMenuTarget,
  type DshUseContextMenu,
  type RenderFactorySlot,
  type RenderSlot,
  type SessionStatusSnapshot,
  type SessionsSnapshot,
  type SnapshotSelectorHook,
  type Translate,
  type WorkspaceView,
} from '@dsh-workbench/shared';
import { SessionEmpty } from './SessionEmpty';
import { SessionOverflow } from './SessionOverflow';
import { SessionRow } from './SessionRow';
import { SessionSearchResults } from '../search/SessionSearchResults';
import {
  currentRowSessionId,
  orderSessionRows,
  sessionRows,
  type LongTaskPresence,
  type SessionSearch,
} from '@/modules/sessions';
import { useScrollEdges } from './use-scroll-edges';
import { useSessionSearch } from '../search/use-session-search';
import { useSessionWatermark } from './use-session-watermark';
import { scrollActiveRowIntoView } from './scroll-active-row';
import styles from './SessionList.module.css';

export interface SessionListProps {
  workspace: WorkspaceView | null;
  workspaces: readonly WorkspaceView[];
  pinnedIds: readonly string[];
  archived: readonly string[];
  engaged: ReadonlySet<string>;
  panelActive: boolean;
  pending?: boolean | undefined;
  longTasks: LongTaskPresence;
  query: string;
  searchSessions: SessionSearch;
  useSessions: SnapshotSelectorHook<SessionsSnapshot>;
  useSessionStatus: SnapshotSelectorHook<SessionStatusSnapshot>;
  useSessionMenuTarget: SnapshotSelectorHook<DshContextMenuTarget | null>;
  useContextMenu: DshUseContextMenu;
  onOpen: (sessionId: string) => void;
  onOpenSearchResult: (sessionId: string) => void;
  renderSlot: RenderSlot;
  renderFactorySlot: RenderFactorySlot;
  t: Translate;
}

export function SessionList({
  workspace,
  workspaces,
  pinnedIds,
  archived,
  engaged,
  panelActive,
  pending = false,
  longTasks,
  query,
  searchSessions,
  useSessions,
  useSessionStatus,
  useSessionMenuTarget,
  useContextMenu,
  onOpen,
  onOpenSearchResult,
  renderSlot,
  renderFactorySlot,
  t,
}: SessionListProps) {
  const list = useSessions((state) => state);
  const statusById = useSessionStatus((state) => state);
  const loading = pending || list.phase === 'pending';

  const pinned = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const archivedSet = useMemo(() => new Set(archived), [archived]);

  const currentId = panelActive ? undefined : currentRowSessionId(list);
  const rows = useMemo(() => {
    if (workspace === null) return [];
    return orderSessionRows(sessionRows(workspace.sessionIds, list, archivedSet, currentId, engaged), pinned, archivedSet);
  }, [workspace, list, archivedSet, currentId, pinned, engaged]);

  const workspaceId = workspace?.workspaceId;
  const watermark = useSessionWatermark({
    workspaceId,
    rows,
    currentId,
    statusById,
    list,
    pinned,
    archivedSet,
    longTasks,
  });
  const search = useSessionSearch({
    workspaceId,
    query,
    workspaces,
    list,
    archivedSet,
    engaged,
    searchSessions,
  });
  const shownRows = watermark.visible.rows;
  const searchRows = search.searching ? search.hits.hits.map((hit) => hit.row) : [];

  const listRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(listRef, search.searching ? searchRows : shownRows);
  useEffect(() => {
    if (search.searching) return;
    scrollActiveRowIntoView(listRef.current);
  }, [currentId, search.searching, workspaceId]);
  useEffect(() => {
    if (!search.searching) return;
    const element = listRef.current;
    if (element !== null) element.scrollTop = 0;
  }, [search.searching, query]);

  if (workspace === null) return loading ? null : <SessionEmpty label={t('session.noProject')} />;
  if (rows.length === 0 && !search.searching) {
    return loading ? null : <SessionEmpty label={t('session.empty')} />;
  }

  return (
    <div
      ref={listRef}
      className={cx(styles.sessions, edges.canScrollUp && styles.fadeTop, edges.canScrollDown && styles.fadeBottom)}
      role="tree"
      aria-label={search.searching ? t('session.search.results') : t('session.list.label')}
    >
      {search.searching ? (
        <SessionSearchResults
          search={search}
          scrollRef={listRef}
          statusById={statusById}
          list={list}
          pinned={pinned}
          archivedSet={archivedSet}
          longTasks={longTasks}
          currentId={currentId}
          onOpen={onOpenSearchResult}
          renderSlot={renderSlot}
          t={t}
        />
      ) : (
        <>
          {shownRows.map((row) => {
            const node = watermark.nodesById.get(row.id);
            if (node === undefined) return null;
            return (
              <SessionRow
                key={row.id}
                node={node}
                active={row.id === currentId}
                openSession={onOpen}
                useContextMenu={useContextMenu}
                useSessionMenuTarget={useSessionMenuTarget}
                renderSlot={renderSlot}
                renderFactorySlot={renderFactorySlot}
                t={t}
              />
            );
          })}
          {watermark.expandedAll || watermark.visible.hiddenCount > 0 ? (
            <SessionOverflow
              hiddenCount={watermark.visible.hiddenCount}
              expanded={watermark.expandedAll}
              onExpand={watermark.expand}
              onCollapse={watermark.collapse}
              t={t}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
