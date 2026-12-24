import { Fragment, createElement as h, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  currentSessionId,
  nextRecentReveal,
  recentSessions,
  recentSessionsWindow,
  sessionNode,
} from '@/modules/sessions';
import { Button, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { cx } from '@dsh-workbench/shared';
import { SessionOverflow } from '../session/SessionOverflow';
import { SessionRow } from '../session/SessionRow';
import { useScrollEdges } from '../session/use-scroll-edges';
import { recentPrefsStore } from './recent-prefs';
import type { RecentGroupProps } from './recent-group-props';
import styles from './RecentGroup.module.css';

export function RecentGroup({
  workspaces,
  sessions,
  statusById,
  archivedIds,
  pinnedIds,
  longTasks,
  panelActive,
  openSession,
  openSessionMenu,
  useContextMenu,
  useSessionMenuTarget,
  renderSlot,
  t,
}: RecentGroupProps) {
  const rows = useMemo(
    () => recentSessions({ workspaces, list: sessions, archivedIds }),
    [workspaces, sessions, archivedIds],
  );
  const pinned = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const currentId = currentSessionId(sessions, panelActive);
  const prefs = useSyncExternalStore(recentPrefsStore.subscribe, recentPrefsStore.getSnapshot);
  const [revealed, setRevealed] = useState<number | null>(null);
  const window = recentSessionsWindow(rows, prefs.limit, revealed);
  const listRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(listRef, prefs.collapsed ? [] : window.visible);

  if (rows.length === 0) return null;
  const toggleCollapsed = (): void => recentPrefsStore.setCollapsed(!prefs.collapsed);
  const expand = (): void => setRevealed(nextRecentReveal(rows, prefs.limit, revealed));
  const collapse = (): void => setRevealed(null);

  return (
    <section className={styles.group} aria-label={t('recent.title')}>
      <Button
        type="button"
        variant="ghost"
        size="md"
        className={styles.head}
        aria-expanded={!prefs.collapsed}
        aria-controls="wb-recent-list"
        aria-label={t(prefs.collapsed ? 'recent.expand' : 'recent.collapse')}
        onClick={toggleCollapsed}
      >
        <span className={styles.label}>{t('recent.title')}</span>
        <span className={styles.chevron} aria-hidden="true">
          <IconChevronDownOutlineRegular size={14} />
        </span>
      </Button>
      {prefs.collapsed ? null : (
        <>
          <div
            ref={listRef}
            id="wb-recent-list"
            className={cx(
              styles.list,
              edges.canScrollUp && styles.fadeTop,
              edges.canScrollDown && styles.fadeBottom,
            )}
            role="tree"
            aria-label={t('recent.list.label')}
          >
            {window.visible.map((entry) => {
              const node = sessionNode(
                entry.row,
                statusById,
                sessions,
                pinned,
                archivedIds,
                longTasks.bySession,
                longTasks.waitingBySession,
              );
              return (
                <SessionRow
                  key={entry.row.id}
                  node={node}
                  active={entry.row.id === currentId}
                  meta={entry.workspace}
                  actions={false}
                  openSession={openSession}
                  openSessionMenu={openSessionMenu}
                  useContextMenu={useContextMenu}
                  useSessionMenuTarget={useSessionMenuTarget}
                  renderSlot={renderSlot}
                  t={t}
                />
              );
            })}
          </div>
          {window.hasOverflow ? (
            <SessionOverflow
              hiddenCount={window.hiddenCount}
              expanded={window.expandedAll}
              onExpand={expand}
              onCollapse={collapse}
              t={t}
              variant="recent"
            />
          ) : null}
        </>
      )}
    </section>
  );
}
