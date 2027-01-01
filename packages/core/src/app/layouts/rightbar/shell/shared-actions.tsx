import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { Spinner } from '@dsh-workbench/shared';
import { actionLabelKey, isHighlightAction, progressKeyOf } from '../market-state/market-action-spec';
import type { Pending } from '../market-rows/market-pending-rows';
import { progressLabelOf, progressRowStepText } from '../market-rows/market-progress-text';
import type { MarketProgress } from '../market-rows/market-display';
import styles from '../../market/market-shared.module.css';
import rightStyles from '../market-rightbar.module.css';
import type { MarketRowAction } from '../market-rows/market-rows';

export function SharedActions({
  t,
  actions,
  running,
  progress,
  locked,
  onAct,
}: {
  readonly t: Translate;
  readonly actions: readonly MarketRowAction[];
  readonly running: Pending | null;
  readonly progress?: MarketProgress | undefined;
  readonly locked: boolean;
  readonly onAct: (action: MarketRowAction) => void;
}) {
  const stepText = progressRowStepText(t, progress);
  return progress !== undefined ? (
    <span className={styles.marketProgress}>
      <Spinner size={14} />
      {progressLabelOf(t, progress)}
      {stepText === null ? null : <span className={rightStyles.marketStep}>{stepText}</span>}
    </span>
  ) : running !== null ? (
    <span className={styles.marketProgress}>
      <Spinner size={14} />
      {t(progressKeyOf(undefined, running.action))}
    </span>
  ) : actions.length === 0 ? null : (
    <span className={rightStyles.marketActions}>
      {actions.map((action) => (
        <Button
          key={action}
          type="button"
          size="sm"
          variant="outline"
          className={isHighlightAction(action) ? rightStyles.marketUpdateAction : undefined}
          disabled={locked}
          onClick={() => onAct(action)}
        >
          {t(actionLabelKey(undefined, action))}
        </Button>
      ))}
    </span>
  );
}
