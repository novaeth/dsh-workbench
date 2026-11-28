import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, IconWarningTriangleOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';

import { Tip } from '@/shared/components/Tip';
import styles from './UnusableMark.module.css';

export function UnusableMark({ t, onOpenMarket }: { t: Translate; onOpenMarket: () => void }) {
  const label = t('panels.unusable');
  return (
    <Tip label={label}>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={styles.mark}
        aria-label={label}
        icon={<IconWarningTriangleOutlineRegular size={12} />}
        onClick={onOpenMarket}
      />
    </Tip>
  );
}
