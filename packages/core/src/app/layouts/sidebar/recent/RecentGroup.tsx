import { Fragment, createElement as h, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  UNGROUPED_LABEL_KEY,
  currentRowSessionId,
  nextRecentReveal,
  recentSessions,
  recentSessionsWindow,
  sessionNode,
} from '@/modules/sessions';
import { Button, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { cx, workspaceLabelTextOf } from '@dsh-workbench/shared';
import { SessionOverflow } from '../session/SessionOverflow';
import { SessionRow } from '../session/SessionRow';
import { useScrollEdges } from '../session/use-scroll-edges';
import { sidebarPrefsRuntime } from '../sidebar-prefs-runtime';
import type { RecentGroupProps } from './recent-group-props';
import styles from './RecentGroup.module.css';

const RECENT_MENU_OPENER_PREFIX = 'wb-recent:';

function focusRecentMenu(): () => void {
  let frame = 0;
  let attempts = 0;
  const focus = (): void => {
    const menu = document.querySelector<HTMLElement>('[role="menu"][data-context-menu]');
    if (menu !== null && !menu.contains(document.activeElement)) {
      const first = [...menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].find(
        (item) => item.getClientRects().length > 0,
      );
      if (first !== undefined) {
        first.focus({ preventScroll: true });
        return;
      }
    }
    if (menu !== null || attempts >= 40) return;
    attempts += 1;
    frame = window.requestAnimationFrame(focus);
  };
  frame = window.requestAnimationFrame(focus);
  return () => window.cancelAnimationFrame(frame);
}

export function RecentGroup({
  workspaces,
  sessions,
  statusById,
  archivedIds,
  orderIds,
  orderRows,
  orderLoaded,
  pinnedIds,
  engaged,
  longTasks,
  panelActive,
  openSession,
  useContextMenu,
  useSessionMenuTarget,
  useSessionMenuOpener,
  renderSlot,
  renderFactorySlot,
  t,
}: RecentGroupProps) {
  const rows = useMemo(
    () =>
      recentSessions({
        workspaces,
        list: sessions,
        archivedIds,
        orderIds,
        rows: orderRows,
        orderLoaded,
        engaged,
      }),
    [workspaces, sessions, archivedIds, orderIds, orderRows, orderLoaded, engaged],
  );
  const pinned = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const currentId = panelActive ? undefined : currentRowSessionId(sessions);
  const prefsStore = sidebarPrefsRuntime().prefs;
  const prefs = useSyncExternalStore(prefsStore.subscribe, prefsStore.getSnapshot);
  const [revealed, setRevealed] = useState<number | null>(null);
  const window = recentSessionsWindow(rows, prefs.limit, revealed);
  const listRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(listRef, prefs.collapsed ? [] : window.visible);
  const menuOpener = useSessionMenuOpener((value) => value);
  const recentMenuOpen = menuOpener?.startsWith(RECENT_MENU_OPENER_PREFIX) ?? false;

  useEffect(() => {
    if (!recentMenuOpen) return;
    return focusRecentMenu();
  }, [menuOpener, recentMenuOpen]);

  if (rows.length === 0) return null;
  const toggleCollapsed = (): void => prefsStore.setCollapsed(!prefs.collapsed);
  const expand = (): void => setRevealed(nextRecentReveal(rows, prefs.limit, revealed));
  const collapse = (): void => setRevealed(null);

  return (
    <section
      className={cx(styles.group, recentMenuOpen && styles.recentMenuOpen)}
      aria-label={t('recent.title')}
    >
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
                  meta={
                    entry.ungrouped === true
                      ? t(UNGROUPED_LABEL_KEY)
                      : workspaceLabelTextOf(entry.workspace, t('project.group.defaultWorkspace'))
                  }
                  showPin={false}
                  menuOpener={`${RECENT_MENU_OPENER_PREFIX}${entry.row.id}`}
                  openSession={openSession}
                  useContextMenu={useContextMenu}
                  useSessionMenuTarget={useSessionMenuTarget}
                  renderSlot={renderSlot}
                  renderFactorySlot={renderFactorySlot}
                  t={t}
                />
              );
            })}
            {window.hiddenCount > 0 || window.expandedAll ? (
              <SessionOverflow
                hiddenCount={window.hiddenCount}
                expanded={window.expandedAll}
                onExpand={expand}
                onCollapse={collapse}
                t={t}
                variant="recent"
              />
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
