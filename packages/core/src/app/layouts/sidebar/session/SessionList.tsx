import { Fragment, createElement as h, useEffect, useMemo, useRef } from 'react';
import {
  cx,
  type DshContextMenuTarget,
  type DshMenuPoint,
  type DshUseContextMenu,
  type RenderSlot,
  type SessionStatusSnapshot,
  type SessionsSnapshot,
  type SnapshotSelectorHook,
  type Translate,
  type WorkspaceView,
} from '@dsh-workbench/shared';
import { SessionOverflow } from './SessionOverflow';
import { SessionRow } from './SessionRow';
import {
  SESSION_SEARCH_RESULT_LIMIT,
  currentRowSessionId,
  orderSessionRows,
  sessionNode,
  sessionRows,
  type LongTaskPresence,
  type SessionSearch,
} from '@/modules/sessions';
import { useScrollEdges } from './use-scroll-edges';
import { useSessionSearch } from './use-session-search';
import { useSessionWatermark } from './use-session-watermark';
import { scrollActiveRowIntoView } from './scroll-active-row';
import { SessionSearchSkeleton } from './SessionSearchSkeleton';

export interface SessionListProps {
  workspace: WorkspaceView | null;
  workspaces: readonly WorkspaceView[];
  pinnedIds: readonly string[];
  archived: readonly string[];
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
  openSessionMenu: (sessionId: string, displayTitle: string, point: DshMenuPoint, opener?: string) => void;
  renderSlot: RenderSlot;
  t: Translate;
}

export function SessionList({
  workspace,
  workspaces,
  pinnedIds,
  archived,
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
  openSessionMenu,
  renderSlot,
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
    return orderSessionRows(sessionRows(workspace.sessionIds, list, archivedSet, currentId), pinned, archivedSet);
  }, [workspace, list, archivedSet, currentId, pinned]);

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
    searchSessions,
  });
  const shownRows = search.searching ? search.rows : watermark.visible.rows;

  const listRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(listRef, shownRows);
  useEffect(() => {
    if (search.searching) return;
    scrollActiveRowIntoView(listRef.current);
  }, [currentId, search.searching, workspaceId]);
  useEffect(() => {
    if (!search.searching) return;
    const element = listRef.current;
    if (element !== null) element.scrollTop = 0;
  }, [search.searching, query]);

  if (workspace === null) return loading ? null : <div className="wb-empty">{t('session.noProject')}</div>;
  if (rows.length === 0 && !search.searching) {
    return loading ? null : <div className="wb-empty">{t('session.empty')}</div>;
  }

  return (
    <div
      ref={listRef}
      className={cx('wb-sessions', edges.canScrollUp && 'wb-fadeTop', edges.canScrollDown && 'wb-fadeBottom')}
      role="tree"
      aria-label={search.searching ? t('session.search.results') : t('session.list.label')}
    >
      {search.searching
        ? search.hits.hits.map((hit) => (
            <SessionRow
              key={hit.row.id}
              node={sessionNode(
                hit.row,
                statusById,
                list,
                pinned,
                archivedSet,
                longTasks.bySession,
                longTasks.waitingBySession,
              )}
              meta={hit.snippet === undefined || hit.snippet === '' ? undefined : hit.snippet}
              active={hit.row.id === currentId}
              openSession={onOpenSearchResult}
              openSessionMenu={openSessionMenu}
              useContextMenu={useContextMenu}
              useSessionMenuTarget={useSessionMenuTarget}
              renderSlot={renderSlot}
              t={t}
            />
          ))
        : shownRows.map((row) => {
            const node = watermark.nodesById.get(row.id);
            if (node === undefined) return null;
            return (
              <SessionRow
                key={row.id}
                node={node}
                active={row.id === currentId}
                openSession={onOpen}
                openSessionMenu={openSessionMenu}
                useContextMenu={useContextMenu}
                useSessionMenuTarget={useSessionMenuTarget}
                renderSlot={renderSlot}
                t={t}
              />
            );
          })}
      {search.searching ? (
        <>
          {search.pending ? (
            <div role="status" aria-label={t('session.search.pending')}>
              <SessionSearchSkeleton rows={search.hits.hits.length === 0 ? 2 : 1} />
            </div>
          ) : null}
          {!search.pending && search.hits.hits.length === 0 ? (
            <div className="wb-empty" role="status">{t('session.search.empty')}</div>
          ) : null}
          {!search.pending && search.hits.hasMore ? (
            <div className="wb-empty">{t('session.search.hasMore', { n: SESSION_SEARCH_RESULT_LIMIT })}</div>
          ) : null}
        </>
      ) : watermark.expandedAll || watermark.visible.hiddenCount > 0 ? (
        <SessionOverflow
          hiddenCount={watermark.visible.hiddenCount}
          expanded={watermark.expandedAll}
          onExpand={watermark.expand}
          onCollapse={watermark.collapse}
          t={t}
        />
      ) : null}
    </div>
  );
}
