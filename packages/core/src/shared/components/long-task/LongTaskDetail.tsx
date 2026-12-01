import { createElement as h } from 'react';
import dayjs from 'dayjs';
import type { LongTaskTreeStatus, ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { longTaskIsLive, longTaskProgressIsValid, useLongTaskStopArm } from '@dsh-workbench/shared';
import { Button, StateDot, type StateDotState } from '@deepseek-ai/dsh-client-ui-primitives';
import type { LongTaskActions } from '@/shared/hooks/use-long-task-actions';
import { elapsedOf, fullDurationText } from './long-task-format';
import { LongTaskStageTree } from './LongTaskStageTree';
import styles from './LongTaskDetail.module.css';

const STATE_LABEL: Readonly<Record<LongTaskTreeStatus, string>> = {
  running: 'longTask.state.running',
  stopping: 'longTask.state.stopping',
  'needs-human': 'longTask.state.needsHuman',
  stopped: 'longTask.state.stopped',
  ok: 'longTask.state.ok',
  failed: 'longTask.state.failed',
};

const DOT_STATE: Readonly<Record<LongTaskTreeStatus, StateDotState>> = {
  running: 'ongoing',
  stopping: 'ongoing',
  'needs-human': 'warning',
  stopped: 'idle',
  ok: 'done',
  failed: 'error',
};

export interface LongTaskDetailProps {
  readonly row: ShellLongTaskRow;
  readonly removed: boolean;
  readonly stale: boolean;
  readonly t: Translate;
  readonly actions: LongTaskActions;
  readonly onBack: () => void;
  readonly onRetry: () => void;
}

export function LongTaskDetail({ row, removed, stale, t, actions, onBack, onRetry }: LongTaskDetailProps) {
  const stopArm = useLongTaskStopArm();
  const live = longTaskIsLive(row.status);
  const headline = row.headline === undefined || row.headline.trim() === '' ? row.target : row.headline;
  const elapsed = elapsedOf(row, live, dayjs().valueOf());
  const duration = elapsed === null ? null : fullDurationText(t, elapsed);
  const stopping = actions.stopping === row.id;
  const canStop = live && row.stoppable && row.status !== 'stopping';
  const needs = row.status === 'needs-human';
  const progress = longTaskProgressIsValid(row.progress)
    ? t('longTask.progress.text', { done: row.progress.done, total: row.progress.total })
    : null;
  const stopLabel = stopArm.armed
    ? t('longTask.stopConfirm')
    : stopping
      ? t('longTask.stopPending')
      : t('longTask.stop.short');
  return h(
    'article',
    { className: styles.detail },
    h(
      'header',
      { className: styles.head },
      h(
        'div',
        { className: styles.headTop },
        h(
          Button,
          { type: 'button', size: 'sm', variant: 'ghost', onClick: onBack },
          t('longTask.detail.back'),
        ),
        canStop
          ? h(
              Button,
              {
                type: 'button',
                size: 'sm',
                variant: 'outline',
                disabled: stopping,
                'aria-label': stopArm.armed
                  ? t('longTask.stopArmed')
                  : t('longTask.stop', { label: headline }),
                onClick: () => {
                  if (!stopArm.armed) {
                    stopArm.arm();
                    return;
                  }
                  stopArm.disarm();
                  actions.stop(row);
                },
              },
              stopLabel,
            )
          : null,
      ),
      h(
        'div',
        { className: styles.titleRow },
        h(StateDot, { state: DOT_STATE[row.status], size: 10 }),
        h('h1', { className: styles.title }, headline),
        h('span', { className: needs ? styles.statusNeeds : styles.status }, t(STATE_LABEL[row.status])),
      ),
      h(
        'p',
        { className: styles.meta },
        h('span', null, row.workspace),
        h('span', { className: styles.sep, 'aria-hidden': 'true' }, '·'),
        h('span', null, row.unit),
        row.session === undefined
          ? null
          : h(
              'span',
              { className: styles.metaSeparated },
              t('longTask.detail.session', { name: row.session }),
            ),
        progress === null
          ? null
          : h('span', { className: styles.metaSeparated }, progress),
        duration === null
          ? null
          : h('span', { className: styles.metaTime }, duration),
      ),
      actions.stopFailed === null
        ? null
        : h('p', { className: styles.stopFailed }, actions.stopFailed),
      actions.recheckFailed === null
        ? null
        : h('p', { className: styles.actionFailed }, actions.recheckFailed),
      actions.answerFailed === null
        ? null
        : h('p', { className: styles.actionFailed }, actions.answerFailed),
      removed ? h('p', { className: styles.banner }, t('longTask.detail.removed')) : null,
      stale
        ? h(
            'p',
            { className: styles.banner },
            t('longTask.detail.stale'),
            h(
              Button,
              { type: 'button', size: 'sm', variant: 'ghost', onClick: onRetry },
              t('longTask.detail.retry'),
            ),
          )
        : null,
    ),
    h(LongTaskStageTree, {
      key: 'tree-' + String(actions.answeredAt),
      snapshot: row.snapshot,
      t,
      onRecheck: (stageId) => actions.recheck(row, stageId),
      onAnswer: (stageId, values) => actions.answer(row, stageId, values),
      answering: actions.answering === row.id,
      rechecking: actions.rechecking === row.id,
    }),
  );
}
