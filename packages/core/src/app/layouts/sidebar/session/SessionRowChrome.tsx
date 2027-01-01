import { createElement as h, type KeyboardEvent, type PointerEventHandler, type ReactNode } from 'react';
import type {
  DshContextMenuTriggerProps,
  RenderSlot,
  SessionId,
  Translate,
} from '@dsh-workbench/shared';
import { relativeTimeAgo } from '@dsh-workbench/shared';
import { HoverCard, StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import type { SessionNode, SessionStatusDot } from '@/modules/sessions';
import styles from './SessionRowChrome.module.css';

export function SessionLeading({
  node,
  statuses,
  renderSlot,
}: {
  readonly node: SessionNode;
  readonly statuses: readonly SessionStatusDot[];
  readonly renderSlot: RenderSlot;
}): JSX.Element | null {
  if (node.blank) return null;
  const primary = statuses[0];
  return (
    <span className={styles.leading}>
      {primary !== undefined && primary.state !== 'idle' ? (
        <StateDot state={primary.state} />
      ) : (
        renderSlot('sidebar.session.row.leading', { sessionId: node.id as SessionId })
      )}
      {statuses.map((status) => (
        <span className={styles.visuallyHidden} key={status.label}>
          {status.label}
        </span>
      ))}
    </span>
  );
}

export function SessionHoverContent({
  node,
  statuses,
  renderSlot,
  t,
}: {
  readonly node: SessionNode;
  readonly statuses: readonly SessionStatusDot[];
  readonly renderSlot: RenderSlot;
  readonly t: Translate;
}): JSX.Element {
  return (
    <div className={styles.hover}>
      <div className={styles.hoverTitle}>{node.blank ? t('session.new') : node.title}</div>
      {node.cwd === undefined || node.cwd === '' ? null : (
        <div className={styles.hoverPath}>{node.cwd}</div>
      )}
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

export function activateSessionRow(
  event: KeyboardEvent<HTMLElement>,
  open: () => void,
  disabled = false,
): void {
  if (disabled) return;
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  open();
}

export interface SessionRowChromeProps {
  readonly node: SessionNode;
  readonly statuses: readonly SessionStatusDot[];
  readonly renderSlot: RenderSlot;
  readonly t: Translate;
  readonly className: string;
  readonly active: boolean;
  readonly onOpen: () => void;
  readonly copyText?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly triggerProps?: DshContextMenuTriggerProps | undefined;
  readonly onPointerEnter?: PointerEventHandler<HTMLDivElement> | undefined;
  readonly onPointerLeave?: PointerEventHandler<HTMLDivElement> | undefined;
  readonly children: ReactNode;
}

export function SessionRowChrome({
  node,
  statuses,
  renderSlot,
  t,
  className,
  active,
  onOpen,
  copyText,
  disabled,
  triggerProps,
  onPointerEnter,
  onPointerLeave,
  children,
}: SessionRowChromeProps): JSX.Element {
  return (
    <HoverCard
      anchor={
        <div
          {...triggerProps}
          className={className}
          role="treeitem"
          aria-selected={active}
          tabIndex={0}
          onClick={onOpen}
          onKeyDown={(event) => {
            activateSessionRow(event, onOpen, disabled);
            triggerProps?.onKeyDown?.(event);
          }}
          onPointerEnter={onPointerEnter}
          onPointerLeave={onPointerLeave}
        >
          {children}
        </div>
      }
      content={
        <SessionHoverContent node={node} statuses={statuses} renderSlot={renderSlot} t={t} />
      }
      openDelayMs={800}
      disabled={disabled}
      copyText={copyText}
      copyLabel={t('session.copy')}
      copiedLabel={t('hover.copied')}
    />
  );
}
