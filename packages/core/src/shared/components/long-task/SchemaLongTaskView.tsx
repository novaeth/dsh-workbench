import { createElement as h, Fragment } from 'react';
import dayjs from 'dayjs';
import type {
  CardViewLongTask,
  LongTaskStatus,
  ShellLongTaskRow,
  Translate,
} from '@dsh-workbench/shared';
import { LongTaskRow, longTaskIsLive } from '@dsh-workbench/shared';
import { compactDuration, elapsedOf, fullDurationText } from './long-task-format';
import { interventionOf } from './long-task-intervention';

const STATE_KEYS: Readonly<Record<LongTaskStatus, string>> = {
  running: 'longTask.state.running',
  stopping: 'longTask.state.stopping',
  'needs-human': 'longTask.state.needsHuman',
  'needs-login': 'longTask.state.needsLogin',
  stopped: 'longTask.state.stopped',
  ok: 'longTask.state.ok',
  failed: 'longTask.state.failed',
};

export interface SchemaLongTaskViewProps {
  readonly rows: readonly ShellLongTaskRow[];
  readonly overrides?: readonly CardViewLongTask[] | undefined;
  readonly stopping: string | null;
  readonly stopFailed: string | null;
  readonly rechecking: string | null;
  readonly recheckFailed: string | null;
  readonly answering: string | null;
  readonly answerFailed: string | null;
  readonly t: Translate;
  readonly onStop: (id: string) => void;
  readonly onRecheck: (id: string) => void;
  readonly onAnswer: (id: string, values: Readonly<Record<string, string>>) => void;
  readonly onLogin: (url: string) => void;
  readonly onOpenUrl: (url: string) => void;
  readonly onCopy: (text: string) => void;
  readonly copied?: string | null | undefined;
  readonly dense?: boolean | undefined;
  readonly context?: string | undefined;
  readonly contextActionLabel?: string | undefined;
  readonly onContextPress?: (() => void) | undefined;
  readonly onOpenDetail?: ((row: ShellLongTaskRow) => void) | undefined;
}

export function SchemaLongTaskView(props: SchemaLongTaskViewProps) {
  const { overrides, rows = [] } = props;
  const {
    stopping,
    stopFailed,
    rechecking,
    recheckFailed,
    answering,
    answerFailed,
    onStop,
    onRecheck,
    onAnswer,
    onLogin,
    onOpenUrl,
    onCopy,
    copied,
    dense,
    context,
    contextActionLabel,
    onContextPress,
    onOpenDetail,
    t,
  } = props;
  const byId =
    overrides === undefined ? undefined : new Map(overrides.map((override) => [override.id, override]));
  const shown = byId === undefined ? rows : rows.filter((row) => byId.has(row.id));
  if (shown.length === 0) return null;
  const now = dayjs().valueOf();

  return h(
    Fragment,
    null,
    ...shown.map((row) => {
      const override = byId?.get(row.id);
      const stepText = row.step ?? '';
      const headline = [override?.headline, row.headline, row.target, stepText].find(
        (one) => one !== undefined && one.trim() !== '',
      ) ?? row.target;
      const loginUrl = row.loginUrl;
      const login =
        row.status === 'needs-login' && loginUrl !== undefined
          ? { label: t('longTask.login'), onOpen: () => onLogin(loginUrl) }
          : undefined;
      const intervention = interventionOf(row, t, {
        copied: copied ?? null,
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
        longTaskIsLive(row.status) && row.status !== 'stopping' && row.stoppable === true
          ? {
              onStop: () => onStop(row.id),
              label: t('longTask.stop', { label: headline }),
              askLabel: t('longTask.stopConfirm'),
              armedLabel: t('longTask.stopArmed'),
              pending: t('longTask.stopPending'),
              busy: stopping === row.id,
              ...(stopFailed === null ? {} : { failed: stopFailed }),
            }
          : undefined;
      const step =
        longTaskIsLive(row.status) || row.status === 'stopped' ? row.step : undefined;
      const dot =
        row.status === 'needs-human' || row.status === 'needs-login' ? 'warning' : undefined;
      const pending = row.status === 'stopping' ? t('longTask.stopPending') : undefined;
      const bareNeed =
        intervention !== undefined &&
        (intervention.actions ?? []).length === 0 &&
        (intervention.fields ?? []).length === 0;
      const inlineIntervention =
        intervention === undefined || bareNeed || onOpenDetail !== undefined ? undefined : intervention;
      const needAction =
        onOpenDetail === undefined || intervention === undefined
          ? undefined
          : {
              label: t('longTask.act.open'),
              onPress: () => onOpenDetail(row),
            };
      const live = longTaskIsLive(row.status);
      const elapsed = elapsedOf(row, live, now);
      const durationText = elapsed === null ? '' : compactDuration(t, elapsed);
      const durationTitle = elapsed === null ? undefined : fullDurationText(t, elapsed);
      return h(LongTaskRow, {
        key: row.id,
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
        ...(login === undefined ? {} : { login }),
        ...(bareNeed && onOpenDetail === undefined ? { hint: intervention?.title ?? '' } : {}),
        ...(inlineIntervention === undefined ? {} : { intervention: inlineIntervention }),
        ...(onOpenDetail === undefined ? {} : { onOpenDetail: () => onOpenDetail(row) }),
        ...(stop === undefined ? {} : { stop }),
        ...(pending === undefined ? {} : { pending }),
        ...(row.progress === undefined ? {} : { progress: row.progress }),
        progressLabel: t('longTask.progress.label'),
        ...(dense === true ? { dense: true } : {}),
      });
    }),
  );
}
