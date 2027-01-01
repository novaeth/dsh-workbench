import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketRow } from '../market-rows/market-row-types';
import styles from '../../market/market-shared.module.css';

export interface MarketRowCheckControl {
  readonly onCheck: () => void;
  readonly checking: boolean;
  readonly failed?: boolean | undefined;
}

export function MarketRowCheck({
  t,
  row,
  control,
  locked,
}: {
  readonly t: Translate;
  readonly row: MarketRow;
  readonly control?: MarketRowCheckControl | undefined;
  readonly locked: boolean;
}) {
  if (control === undefined || row.canCheckUpdate !== true || row.problem !== undefined) return null;
  if (control.checking) {
    return (
      <span className={styles.marketProgress}>
        <Spinner size={14} />
        {t('panels.market.checkingUpdates')}
      </span>
    );
  }
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={locked}
      onClick={control.onCheck}
    >
      {control.failed === true ? t('panels.market.retry') : t('panels.market.checkUpdates')}
    </Button>
  );
}
