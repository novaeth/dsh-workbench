import { Fragment, createElement as h, useRef } from 'react';
import { Tip } from '@/shared/components/Tip';
import type { RenderSlot, SessionId, Translate } from '@dsh-workbench/shared';
import { sessionStatuses, type SessionNode, type SessionStatusDot } from '@/modules/sessions';
import { cx, relativeTimeAgo, relativeTimeCompact, useTextMarquee } from '@dsh-workbench/shared';
import {
  HoverCard,
  IconEllipsisOutlineRegular,
  IconPinFillRegular,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { SessionRowActionProps } from './session-row-props';
import styles from './SessionRow.module.css';

function SessionLeading({
  node,
  statuses,
  renderSlot,
}: {
  node: SessionNode;
  statuses: readonly SessionStatusDot[];
  renderSlot: RenderSlot;
}) {
  if (node.blank) return null;
  const primary = statuses[0];
  if (primary === undefined || primary.state === 'idle') {
    return <>{renderSlot('sidebar.session.row.leading', { sessionId: node.id as SessionId })}</>;
  }
  return (
    <>
      <StateDot state={primary.state} />
      {statuses.map((status) => (
        <span className="wb-visuallyHidden" key={status.label}>
          {status.label}
        </span>
      ))}
    </>
  );
}

function SessionHoverContent({
  node,
  statuses,
  renderSlot,
  t,
}: {
  node: SessionNode;
  statuses: readonly SessionStatusDot[];
  renderSlot: RenderSlot;
  t: Translate;
}) {
  return (
    <div className={styles.hover}>
      <div className={styles.hoverTitle}>{node.blank ? t('session.new') : node.title}</div>
      {node.blank ? null : (
        <div className={styles.hoverTime}>{relativeTimeAgo(node.updatedAt, t)}</div>
      )}
      {renderSlot('sidebar.session.row.hover', { sessionId: node.id as SessionId })}
      {statuses.map((status) => (
        <div className={styles.hoverStatus} key={status.label}>
          <StateDot state={status.state} />
          <span>{status.label}</span>
        </div>
      ))}
    </div>
  );
}

export interface SessionRowProps extends SessionRowActionProps {
  readonly node: SessionNode;
  readonly active: boolean;
  readonly meta?: string | undefined;
  readonly showPin?: boolean;
  readonly menuOpener?: string | undefined;
}

export function SessionRow({
  node,
  active,
  meta,
  openSession,
  openSessionMenu,
  useContextMenu,
  useSessionMenuTarget,
  renderSlot,
  t,
  showPin = true,
  menuOpener,
}: SessionRowProps) {
  const menuTrigger = useContextMenu();
  const menuOpen = useSessionMenuTarget(
    (target) => target?.kind === 'session' && target.value.sessionId === node.id,
  );
  const statuses = sessionStatuses(node, t);
  const label = node.blank ? t('session.new') : node.title;
  const titleRef = useRef<HTMLSpanElement>(null);
  const marquee = useTextMarquee(() => titleRef.current);
  const trailing = statuses[0]?.trailingLabel;
  const twoLine = meta !== undefined;

  const owner = { sessionId: node.id as SessionId, displayTitle: node.title };
  const menuTarget = { kind: 'session', value: owner } as const;

  return (
    <HoverCard
      anchor={
        <div
          className={cx(
            styles.row,
            twoLine && styles.rowMeta,
            active && styles.selected,
            menuOpen && styles.menuOpen,
            !showPin && styles.hidePin,
          )}
          role="treeitem"
          aria-selected={active}
          tabIndex={0}
          onClick={() => openSession(node.id)}
          {...menuTrigger.getTriggerProps(node.blank ? undefined : menuTarget, {
            onKeyDown: (event) => {
              if (menuOpen) return;
              if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
              if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              openSession(node.id);
            },
          }, menuOpener)}
          onPointerEnter={marquee.enter}
          onPointerLeave={() => {
            if (!menuOpen) marquee.leave();
          }}
        >
          <span className={styles.leading}>
            <SessionLeading node={node} statuses={statuses} renderSlot={renderSlot} />
          </span>

          {twoLine ? (
            <span className={styles.body}>
              <span className={cx(styles.title)} ref={titleRef}>{label}</span>
              <span className={styles.meta}>{meta}</span>
            </span>
          ) : (
            <span className={styles.title} ref={titleRef}>{label}</span>
          )}

          {node.blank ? null : (
            <span
              className={styles.time}
              aria-hidden={trailing === undefined ? undefined : true}
            >
              {trailing ?? relativeTimeCompact(node.updatedAt, t)}
            </span>
          )}

          {node.blank ? null : (
            <span className={styles.trailing}>
              {renderSlot('sidebar.session.row.trailing', { sessionId: node.id as SessionId })}
            </span>
          )}

          {showPin && node.pinned ? (
            <Tip label={t('session.pinned')}>
              <span
                className={styles.pin}
                role="img"
                aria-label={t('session.pinned')}
              >
                <IconPinFillRegular size={14} />
              </span>
            </Tip>
          ) : null}

          {node.blank ? null : (
            <span className={styles.rowActions} onClick={(event) => event.stopPropagation()}>
              <button
                type="button"
                className={styles.actionButton}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={t('session.actions', { name: label })}
                data-context-menu-trigger=""
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  event.currentTarget.focus({ preventScroll: true });
                  const rect = event.currentTarget.getBoundingClientRect();
                  openSessionMenu(node.id, node.title, { x: rect.left, y: rect.bottom }, menuOpener);
                }}
              >
                <IconEllipsisOutlineRegular size={16} />
              </button>
              {renderSlot('sidebar.workspaces.session.row.action', owner)}
            </span>
          )}
        </div>
      }
      content={
        <SessionHoverContent node={node} statuses={statuses} renderSlot={renderSlot} t={t} />
      }
      openDelayMs={800}
      disabled={menuOpen}
      copyText={node.blank || node.title === '' ? undefined : node.title}
      copyLabel={t('session.copy')}
      copiedLabel={t('hover.copied')}
    />
  );
}
