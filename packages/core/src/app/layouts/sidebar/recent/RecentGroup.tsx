import { createElement as h, useMemo } from 'react';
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
  recentSessions,
  sessionNode,
  type LongTaskPresence,
} from '@/modules/sessions';
import { relativeTimeCompact } from '@dsh-workbench/shared';
import { SessionRow } from '../session/SessionRow';
import styles from './RecentGroup.module.css';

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

  if (recent.rows.length === 0) return null;

  return (
    <section className={styles.group} aria-label={t('recent.title')}>
      <div className={styles.head}>
        <span className={styles.label}>{t('recent.title')}</span>
      </div>
      <div className={styles.list} role="tree" aria-label={t('recent.list.label')}>
        {recent.visible.map((entry) => {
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
    </section>
  );
}
