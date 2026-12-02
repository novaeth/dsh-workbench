import { createElement as h, Fragment } from 'react';
import dayjs from 'dayjs';
import type { LongTaskTreeStatus, ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { LongTaskRow, interventionHasBody, longTaskIsLive, longTaskSegmentsOf } from '@dsh-workbench/shared';
import { compactDuration, elapsedOf, fullDurationText } from './long-task-format';
import { interventionOf, type LongTaskInterventionHandlers } from './long-task-intervention';

const STATE_KEYS: Readonly<Record<LongTaskTreeStatus, string>> = {
  running: 'longTask.state.running',
  stopping: 'longTask.state.stopping',
  'needs-human': 'longTask.state.needsHuman',
  stopped: 'longTask.state.stopped',
  ok: 'longTask.state.ok',
  failed: 'longTask.state.failed',
};

export interface SchemaLongTaskViewProps extends LongTaskInterventionHandlers {
  readonly rows: readonly ShellLongTaskRow[];
  readonly t: Translate;
  readonly stopping: string | null;
  readonly stopFailed: string | null;
  readonly onStop: (row: ShellLongTaskRow) => void;
  readonly onOpenDetail?: ((row: ShellLongTaskRow) => void) | undefined;
  readonly dense?: boolean | undefined;
  readonly context?: string | undefined;
  readonly contextActionLabel?: string | undefined;
  readonly onContextPress?: (() => void) | undefined;
}

export function SchemaLongTaskView(props: SchemaLongTaskViewProps) {
  const {
    rows,
    t,
    stopping,
    stopFailed,
    onStop,
    onOpenDetail,
    dense,
    context,
    contextActionLabel,
    onContextPress,
    copied,
    rechecking,
    recheckFailed,
    answering,
    answerFailed,
    onOpenUrl,
    onCopy,
    onRecheck,
    onAnswer,
  } = props;
  if (rows.length === 0) return null;
  const now = dayjs().valueOf();

  return h(
    Fragment,
    null,
    ...rows.map((row) => {
      const headline = row.headline === undefined || row.headline.trim() === '' ? row.target : row.headline;
      const live = longTaskIsLive(row.status);
      const intervention = interventionOf(row, t, {
        copied,
        rechecking,
        recheckFailed,
        answering,
        answerFailed,
        onOpenUrl,
        onCopy,
        onRecheck,
        onAnswer,
      });
      const stop =
        live && row.status !== 'stopping' && row.stoppable
          ? {
              onStop: () => onStop(row),
              label: t('longTask.stop', { label: headline }),
              askLabel: t('longTask.stopConfirm'),
              armedLabel: t('longTask.stopArmed'),
              pending: t('longTask.stopPending'),
              busy: stopping === row.id,
              ...(stopFailed === null ? {} : { failed: stopFailed }),
            }
          : undefined;
      const step =
        live || row.status === 'stopped' || row.status === 'failed' ? row.current : undefined;
      const dot = row.status === 'needs-human' ? 'warning' : undefined;
      const pending = row.status === 'stopping' ? t('longTask.stopPending') : undefined;
      const bareNeed = intervention !== undefined && !interventionHasBody(intervention);
      const inlineIntervention =
        intervention === undefined || bareNeed || (intervention.fields ?? []).length > 0
          ? undefined
          : onOpenDetail === undefined
            ? intervention
            : { ...intervention, hint: undefined };
      const needAction =
        onOpenDetail === undefined || intervention === undefined || inlineIntervention !== undefined
          ? undefined
          : {
              label: t('longTask.act.open'),
              onPress: () => onOpenDetail(row),
            };
      const elapsed = elapsedOf(row, live, now);
      const durationText = elapsed === null ? '' : compactDuration(t, elapsed);
      const durationTitle = elapsed === null ? undefined : fullDurationText(t, elapsed);
      return h(LongTaskRow, {
        key: row.unit + '\u0000' + row.id,
        status: row.status,
        headline,
        ...(context === undefined ? {} : { context }),
        ...(contextActionLabel === undefined ? {} : { contextActionLabel }),
        ...(onContextPress === undefined ? {} : { onContextPress }),
        ...(step === undefined || step === '' ? {} : { step }),
        ...(needAction === undefined ? {} : { action: needAction }),
        ...(durationText === '' ? {} : { durationText }),
        ...(durationTitle === undefined ? {} : { durationTitle }),
        dotLabel: t(STATE_KEYS[row.status]),
        ...(dot === undefined ? {} : { dot }),
        ...(row.status === 'failed' && row.why !== undefined ? { problem: row.why } : {}),
        ...(bareNeed && onOpenDetail === undefined ? { hint: intervention?.title ?? '' } : {}),
        ...(inlineIntervention === undefined ? {} : { intervention: inlineIntervention }),
        ...(inlineIntervention === undefined || onOpenDetail === undefined ? {} : { interventionInline: true }),
        ...(onOpenDetail === undefined ? {} : { onOpenDetail: () => onOpenDetail(row) }),
        ...(stop === undefined ? {} : { stop }),
        ...(pending === undefined ? {} : { pending }),
        progress: row.progress,
        segments: longTaskSegmentsOf(row.snapshot),
        progressLabel: t('longTask.progress.label'),
        ...(dense === true ? { dense: true } : {}),
      });
    }),
  );
}
