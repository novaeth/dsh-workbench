import { createElement as h } from 'react';
import dayjs from 'dayjs';
import type { LongTaskTreeStatus, ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import {
  ProgressBar,
  Spinner,
  longTaskIsLive,
  longTaskProgressIsValid,
  longTaskSegmentsOf,
  useLongTaskStopArm,
  type ProgressBarTone,
} from '@dsh-workbench/shared';
import {
  Button,
  IconChevronLeftOutlineRegular,
  IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { LongTaskActions } from '@/shared/hooks/data/use-long-task-actions';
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
  const segments = longTaskSegmentsOf(row.snapshot);
  const progress = longTaskProgressIsValid(row.progress)
    ? t('longTask.progress.text', { done: row.progress.done, total: row.progress.total })
    : null;
  const progressTone: ProgressBarTone =
    row.status === 'failed'
      ? 'bad'
      : row.status === 'needs-human'
        ? 'warn'
        : row.status === 'ok'
          ? 'ok'
          : row.status === 'stopped'
            ? 'neutral'
            : 'busy';
  const stopLabel = stopArm.armed
    ? t('longTask.stopConfirm')
    : stopping
      ? t('longTask.stopPending')
      : t('longTask.stop.short');
  return h(
    'article',
    { className: styles.detail, 'data-long-task-detail': '' },
    h(
      'header',
      { className: styles.head, 'data-long-task-head': '' },
      h(
        'div',
        { className: styles.headTop },
        h(
          Button,
          {
            type: 'button',
            size: 'sm',
            variant: 'ghost',
            icon: h(IconChevronLeftOutlineRegular, { size: 16 }),
            onClick: onBack,
          },
          t('longTask.detail.back'),
        ),
        canStop
          ? h(
              Button,
              {
                type: 'button',
                size: 'sm',
                variant: 'outline',
                className: styles.stop,
                icon: h(IconStopFillRegular, { size: 12 }),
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
      h('div', { className: styles.titleRow }, h('h1', { className: styles.title }, headline)),
      h(
        'div',
        { className: styles.statusBlock },
        h(
          'div',
          { className: styles.statusLine },
          row.status === 'running'
            ? h('span', { className: styles.statusBusy }, h(Spinner, { size: 10 }))
            : null,
          h('span', { className: styles.status, 'data-status': row.status }, t(STATE_LABEL[row.status])),
          duration === null ? null : h('span', { className: styles.statusTime }, duration),
        ),
        progress === null
          ? null
          : h(
              'div',
              { className: styles.statusBar },
              h(ProgressBar, {
                progress: row.progress,
                segments,
                size: 4,
                tone: progressTone,
                label: t('longTask.progress.label'),
              }),
              h('span', { className: styles.statusCount }, progress),
            ),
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
      onOpenUrl: (url) => actions.open(url),
      onAnswer: (stageId, values) => actions.answer(row, stageId, values),
      answering: actions.answering === row.id,
      rechecking: actions.rechecking === row.id,
    }),
  );
}
