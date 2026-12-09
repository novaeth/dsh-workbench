import { createElement as h } from 'react';
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import { IconModules } from '@/shared/components/IconModules';
import type { PanelHint } from '../panel-hint';
import styles from './MarketEntryGlyph.module.css';

export function marketEntryDotOf(hint: PanelHint | null): 'warning' | 'error' | null {
  if (hint === null) return null;
  return hint.tone === 'danger' ? 'error' : 'warning';
}

export function MarketEntryGlyph({
  size = 16,
  hint,
}: {
  readonly size?: number | undefined;
  readonly hint: PanelHint | null;
}) {
  const dot = marketEntryDotOf(hint);
  return (
    <span className={styles.icon} data-market-badge={dot ?? undefined}>
      <IconModules size={size} />
      {dot === null ? null : (
        <span className={styles.dot}>
          <StateDot state={dot} size={8} />
        </span>
      )}
    </span>
  );
}
