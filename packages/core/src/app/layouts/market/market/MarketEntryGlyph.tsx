import { createElement as h } from 'react';
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import { IconModules } from '@/shared/components/IconModules';
import type { PanelHint } from '../../panel-hint';
import styles from './MarketEntryGlyph.module.css';

export function marketEntryDotOf(hint: PanelHint | null): 'warning' | 'error' | null {
  if (hint === null) return null;
  return hint.tone === 'danger' ? 'error' : 'warning';
}

export function MarketEntryGlyph({
  size = 16,
  hint,
  debug,
}: {
  readonly size?: number | undefined;
  readonly hint: PanelHint | null;
  readonly debug?: string | undefined;
}) {
  const dot = marketEntryDotOf(hint);
  return (
    <span className={styles.icon} data-market-badge={dot ?? undefined} data-market-debug={debug}>
      <IconModules size={size} />
      {dot === null ? null : (
        <span className={styles.dot}>
          <StateDot state={dot} size={8} />
        </span>
      )}
    </span>
  );
}
