import { Fragment, createElement as h, useMemo, useState } from 'react';
import type {
  DshContextMenuTarget,
  DshMenuPoint,
  DshUseContextMenu,
  RenderSlot,
  SessionStatusSnapshot,
  SessionsSnapshot,
  SnapshotSelectorHook,
  Translate,
  WorkspaceView,
} from '@dsh-workbench/shared';
import {
  currentSessionId,
  RECENT_SESSION_LIMIT,
  recentSessions,
  sessionNode,
  type LongTaskPresence,
} from '@/modules/sessions';
import {
  STORAGE_KEY_RECENT_COLLAPSED,
  cx,
  readText,
  relativeTimeCompact,
  writeText,
} from '@dsh-workbench/shared';
import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { SessionOverflow } from '../session/SessionOverflow';
import { SessionRow } from '../session/SessionRow';
import styles from './RecentGroup.module.css';

const RECENT_EXPAND_STEP = 10;
const ALL_RECENT = Number.POSITIVE_INFINITY;

export interface RecentGroupProps {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly pinnedIds: readonly string[];
  readonly longTasks: LongTaskPresence;
  readonly panelActive: boolean;
  readonly openSession: (sessionId: string) => void;
  readonly openSessionMenu: (sessionId: string, displayTitle: string, point: DshMenuPoint) => void;
  readonly useContextMenu: DshUseContextMenu;
  readonly useSessionMenuTarget: SnapshotSelectorHook<DshContextMenuTarget | null>;
  readonly renderSlot: RenderSlot;
  readonly t: Translate;
}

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
  const recent = useMemo(
    () => recentSessions({ workspaces, list: sessions, archivedIds }),
    [workspaces, sessions, archivedIds],
  );
  const pinned = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const currentId = currentSessionId(sessions, panelActive);
  const [collapsed, setCollapsed] = useState(
    () => readText(STORAGE_KEY_RECENT_COLLAPSED) === '1',
  );
  const [revealed, setRevealed] = useState(RECENT_SESSION_LIMIT);

  if (recent.rows.length === 0) return null;

  const toggleCollapsed = (): void => {
    const next = !collapsed;
    setCollapsed(next);
    writeText(STORAGE_KEY_RECENT_COLLAPSED, next ? '1' : null);
  };
  const visibleRows = revealed === RECENT_SESSION_LIMIT
    ? recent.visible
    : recent.rows.slice(0, revealed);
  const hiddenCount = recent.rows.length - visibleRows.length;
  const expandedAll = revealed === ALL_RECENT;
  const expand = (): void => {
    setRevealed(hiddenCount <= RECENT_EXPAND_STEP ? ALL_RECENT : revealed + RECENT_EXPAND_STEP);
  };
  const collapse = (): void => setRevealed(RECENT_SESSION_LIMIT);

  return (
    <section className={styles.group} aria-label={t('recent.title')}>
      <button
        type="button"
        className={styles.head}
        aria-expanded={!collapsed}
        aria-controls="wb-recent-list"
        aria-label={t(collapsed ? 'recent.expand' : 'recent.collapse')}
        onClick={toggleCollapsed}
      >
        <span className={styles.label}>{t('recent.title')}</span>
        <span className={styles.chevron} aria-hidden="true">
          <IconChevronDownOutlineRegular size={14} />
        </span>
      </button>
      {collapsed ? null : (
        <>
          <div
            id="wb-recent-list"
            className={cx(styles.list, revealed > RECENT_SESSION_LIMIT && styles.scroll)}
            role="tree"
            aria-label={t('recent.list.label')}
          >
            {visibleRows.map((entry) => {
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
                  meta={`${entry.workspace} · ${relativeTimeCompact(entry.row.updatedAt, t)}`}
                  onOpen={openSession}
                  openSessionMenu={openSessionMenu}
                  useContextMenu={useContextMenu}
                  useSessionMenuTarget={useSessionMenuTarget}
                  renderSlot={renderSlot}
                  t={t}
                />
              );
            })}
          </div>
          {expandedAll || hiddenCount > 0 ? (
            <SessionOverflow
              hiddenCount={hiddenCount}
              expanded={expandedAll}
              onExpand={expand}
              onCollapse={collapse}
              t={t}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
