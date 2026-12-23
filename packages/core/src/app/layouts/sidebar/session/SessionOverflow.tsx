import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';

import styles from './SessionOverflow.module.css';

export type SessionOverflowVariant = 'sessions' | 'recent';

export interface SessionOverflowProps {
  readonly hiddenCount: number;
  readonly expanded: boolean;
  readonly onExpand: () => void;
  readonly onCollapse: () => void;
  readonly t: Translate;
  readonly variant?: SessionOverflowVariant;
}

export function SessionOverflow({
  hiddenCount,
  expanded,
  onExpand,
  onCollapse,
  t,
  variant = 'sessions',
}: SessionOverflowProps) {
  const moreLabel =
    variant === 'recent' ? t('recent.loadMore') : t('session.expand', { n: hiddenCount });
  return (
    <button
      type="button"
      className={styles.overflow}
      aria-expanded={expanded}
      onClick={expanded ? onCollapse : onExpand}
    >
      {expanded ? t('session.collapse') : moreLabel}
    </button>
  );
}
