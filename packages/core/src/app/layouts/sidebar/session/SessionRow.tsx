import { createElement as h, useId, useRef } from 'react';
import type { SessionId } from '@dsh-workbench/shared';
import { sessionStatuses, type SessionNode } from '@/modules/sessions';
import { cx, relativeTimeCompact, useTextMarquee } from '@dsh-workbench/shared';
import { IconPinFillRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { Tip } from '@/shared/components/Tip';
import { SessionLeading, SessionRowChrome } from './SessionRowChrome';
import type { SessionRowActionProps } from './session-row-props';
import styles from './SessionRow.module.css';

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
  useContextMenu,
  useSessionMenuTarget,
  renderSlot,
  renderFactorySlot,
  t,
  showPin = true,
  menuOpener,
}: SessionRowProps) {
  const menuTrigger = useContextMenu();
  const ownMenuOpener = useId();
  const opener = menuOpener ?? ownMenuOpener;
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
    <SessionRowChrome
      node={node}
      statuses={statuses}
      renderSlot={renderSlot}
      t={t}
      className={cx(
        styles.row,
        twoLine && styles.rowMeta,
        active && styles.selected,
        menuOpen && styles.menuOpen,
        !showPin && styles.hidePin,
      )}
      active={active}
      onOpen={() => openSession(node.id)}
      disabled={menuOpen}
      triggerProps={menuTrigger.getTriggerProps(node.blank ? undefined : menuTarget, undefined, opener)}
      onPointerEnter={marquee.enter}
      onPointerLeave={() => {
        if (!menuOpen) marquee.leave();
      }}
      copyText={node.blank || node.title === '' ? undefined : node.title}
    >
      <SessionLeading node={node} statuses={statuses} renderSlot={renderSlot} />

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
          {renderFactorySlot('contextMenu.button', {
            target: menuTarget,
            label: t('session.actions', { name: label }),
            size: 'row',
            opener,
          })}
          {renderSlot('sidebar.workspaces.session.row.action', owner)}
        </span>
      )}
    </SessionRowChrome>
  );
}
