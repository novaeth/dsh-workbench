import { createElement as h } from 'react';
import type {
  LongTaskProgress,
  LongTaskTrail,
  ShellLongTaskRow,
  Translate,
} from '@dsh-workbench/shared';
import {
  ProgressBar,
  longTaskStateTone,
  longTaskStopStage,
} from '@dsh-workbench/shared';
import type { ProgressBarTone } from '@dsh-workbench/shared';
import { IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { DETAIL_STATE_KEYS } from './long-task-detail-model';
import { fullDurationText, trailText } from './long-task-format';
import styles from './LongTaskDetail.module.css';

export interface LongTaskDetailHeadProps {
  readonly row: ShellLongTaskRow;
  readonly t: Translate;
  readonly headline: string;
  readonly meta: readonly string[];
  readonly live: boolean;
  readonly stoppable: boolean;
  readonly armed: boolean;
  readonly stopping: boolean;
  readonly readOnly: boolean;
  readonly onBack: () => void;
  readonly onStop: () => void;
  readonly onStopBlur: () => void;
  readonly trail: LongTaskTrail | null;
  readonly progress: LongTaskProgress | undefined;
  readonly percentText: string;
  readonly progressTone: ProgressBarTone;
}

export function LongTaskDetailHead({
  row,
  t,
  headline,
  meta,
  live,
  stoppable,
  armed,
  stopping,
  readOnly,
  onBack,
  onStop,
  onStopBlur,
  trail,
  progress,
  percentText,
  progressTone,
}: LongTaskDetailHeadProps) {
  const stopStage = longTaskStopStage({ armed, busy: stopping });
  const count =
    progress === undefined ? '' : t('longTask.progress.text', { done: progress.done, total: progress.total });
  return (
    <div>
      <div className={styles.head}>
        <div className={styles.headRow}>
          <button type="button" className={styles.back} aria-label={t('longTask.detail.back')} onClick={onBack}>
            ←
          </button>
          <h1 className={styles.title}>{headline}</h1>
          {!live || !stoppable || row.status === 'stopping' ? null : (
            <button
              type="button"
              className={styles.stop}
              data-stage={stopStage}
              disabled={stopping || readOnly}
              aria-label={armed ? t('longTask.stopArmed') : t('longTask.stop', { label: headline })}
              onClick={onStop}
              onBlur={onStopBlur}
            >
              <IconStopFillRegular size={10} aria-hidden="true" />
            <span className={styles.stopLabel}>{armed ? t('longTask.stopConfirm') : t('longTask.stop.short')}</span>
            </button>
          )}
        </div>
        {meta.length === 0 ? null : <p className={styles.meta}>{meta.join(' · ')}</p>}
      </div>
      <div className={styles.stat}>
        <div className={styles.statHead}>
          <span className={styles.state} data-tone={longTaskStateTone(row.status)}>
            {t(DETAIL_STATE_KEYS[row.status])}
          </span>
          <span className={styles.trail} title={trail === null ? undefined : fullDurationText(t, trail.ms)}>
            {trailText(t, trail)}
          </span>
        </div>
        {progress === undefined ? null : (
          <div className={styles.statProgress}>
            {count === '' ? null : <span className={styles.count}>{count}</span>}
            <span className={styles.bar}>
              <ProgressBar progress={progress} size={4} tone={progressTone} label={t('longTask.progress.label')} />
            </span>
            {percentText === '' ? null : <span className={styles.percent}>{percentText}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
