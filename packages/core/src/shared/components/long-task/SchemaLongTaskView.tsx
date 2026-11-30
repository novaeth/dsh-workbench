import { createElement as h, Fragment } from 'react';
import dayjs from 'dayjs';
import type {
  CardViewLongTask,
  LongTaskRowIntervention,
  LongTaskRowInterventionAction,
  LongTaskStatus,
  ShellLongTaskRow,
  Translate,
} from '@dsh-workbench/shared';
import {
  LONG_TASK_LINK_MAX,
  LongTaskRow,
  longTaskIsLive,
  longTaskTrailOf,
  type LongTaskTrail,
} from '@dsh-workbench/shared';

const URL_PATTERN = /^https?:\/\//i;

const STATE_KEYS: Readonly<Record<LongTaskStatus, string>> = {
  running: 'longTask.state.running',
  'needs-human': 'longTask.state.needsHuman',
  'needs-login': 'longTask.state.needsLogin',
  stopped: 'longTask.state.stopped',
  ok: 'longTask.state.ok',
  failed: 'longTask.state.failed',
};

function fullDurationText(t: Translate, ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return t('longTask.duration.hourMin', { h: hours, m: minutes });
  if (minutes > 0) return t('longTask.duration.minSec', { m: minutes, s: seconds });
  return t('longTask.duration.sec', { s: seconds });
}

function linksOf(
  row: ShellLongTaskRow,
  override: CardViewLongTask | undefined,
  t: Translate,
): readonly { readonly href: string; readonly text: string }[] | undefined {
  const links: { href: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const link of row.links ?? []) {
    if (!URL_PATTERN.test(link.href) || seen.has(link.href)) continue;
    seen.add(link.href);
    links.push({ href: link.href, text: link.text });
  }
  for (const link of override?.links ?? []) {
    if (!URL_PATTERN.test(link.href) || seen.has(link.href)) continue;
    seen.add(link.href);
    links.push({ href: link.href, text: t(link.labelKey) });
  }
  return links.length === 0 ? undefined : links.slice(0, LONG_TASK_LINK_MAX);
}

function elapsedOf(row: ShellLongTaskRow, now: number): number | null {
  const started = row.startedAt === undefined ? Number.NaN : dayjs(row.startedAt).valueOf();
  const ended = longTaskIsLive(row.status) ? now : dayjs(row.at).valueOf();
  return Number.isFinite(started) && Number.isFinite(ended) && ended >= started
    ? ended - started
    : null;
}

function compactDuration(t: Translate, ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return t('longTask.duration.justNow');
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return t('longTask.duration.minutes', { m: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest === 0
      ? t('longTask.duration.hours', { h: hours })
      : t('longTask.duration.hoursMinutes', { h: hours, m: rest });
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0
    ? t('longTask.duration.days', { d: days })
    : t('longTask.duration.daysHours', { d: days, h: restHours });
}

function trailText(t: Translate, trail: LongTaskTrail | null): string {
  if (trail === null) return '';
  const compact = compactDuration(t, trail.ms);
  if (trail.kind === 'running') return t('longTask.time.running', { d: compact });
  if (trail.kind === 'waiting') return t('longTask.time.waiting', { d: compact });
  return trail.ms < 60_000
    ? t('longTask.duration.justNow')
    : t('longTask.time.ended', { d: compact });
}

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
  readonly variant?: 'rows' | 'detail' | undefined;
  readonly onBack?: (() => void) | undefined;
  readonly backLabel?: string | undefined;
}

function interventionOf(
  row: ShellLongTaskRow,
  t: Translate,
  onOpenUrl: (url: string) => void,
  onCopy: (text: string) => void,
  copied: string | null,
  onRecheck: (id: string) => void,
  rechecking: string | null,
  recheckFailed: string | null,
  onAnswer: (id: string, values: Readonly<Record<string, string>>) => void,
  answering: string | null,
  answerFailed: string | null,
): LongTaskRowIntervention | undefined {
  const intervention = row.intervention;
  if (row.status !== 'needs-human' || intervention === undefined) return undefined;
  const actions: LongTaskRowInterventionAction[] = [];
  let primary = true;
  (intervention.actions ?? []).forEach((action, index) => {
    if (action.kind === 'open-url') {
      if (!URL_PATTERN.test(action.url)) return;
      actions.push({
        key: `${row.id}:${index}:open-url`,
        label: action.label ?? t('longTask.act.open'),
        ...(primary ? { primary: true } : {}),
        onPress: () => onOpenUrl(action.url),
      });
      primary = false;
      return;
    }
    actions.push({
      key: `${row.id}:${index}:copy`,
      label: copied === action.text ? t('env.copied') : action.label ?? t('longTask.act.copy'),
      onPress: () => onCopy(action.text),
    });
  });
  if (row.resumable === true) {
    actions.push({
      key: `${row.id}:handled`,
      label: t('longTask.handled'),
      busy: rechecking === row.id,
      onPress: () => onRecheck(row.id),
    });
  }
  const fields = intervention.fields ?? [];
  const withForm = row.answerable === true && fields.length > 0;
  return {
    title: intervention.title,
    ...(intervention.hint === undefined ? {} : { hint: intervention.hint }),
    ...(actions.length === 0 ? {} : { actions }),
    ...(withForm
      ? {
          fields,
          submit: {
            label: intervention.submitLabel ?? t('longTask.submit'),
            busy: answering === row.id,
            failed: answerFailed,
            onSubmit: (values: Readonly<Record<string, string>>) => onAnswer(row.id, values),
          },
        }
      : {}),
    ...(recheckFailed === null ? {} : { failed: recheckFailed }),
  };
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
  variant,
  onBack,
  backLabel,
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
      const intervention = interventionOf(
        row,
        t,
        onOpenUrl,
        onCopy,
        copied ?? null,
        onRecheck,
        rechecking,
        recheckFailed,
        onAnswer,
        answering,
        answerFailed,
      );
      const stop = longTaskIsLive(row.status)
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
      const links = linksOf(row, override, t);
      const seenSteps = new Set(
        (row.history ?? [])
          .map((one) => one.stepId)
          .filter((one) => one !== undefined),
      );
      const pending = (row.plan ?? [])
        .filter((step) => !seenSteps.has(step.id))
        .map((step) => step.title ?? step.id);
      const bareNeed =
        intervention !== undefined &&
        (intervention.actions ?? []).length === 0 &&
        (intervention.fields ?? []).length === 0;
      const inlineIntervention =
        intervention === undefined || bareNeed || onOpenDetail !== undefined
          ? undefined
          : intervention;
      const needAction =
        onOpenDetail === undefined || intervention === undefined
          ? undefined
          : {
              label: t('longTask.act.open'),
              onPress: () => onOpenDetail(row),
            };
      const startedText = row.startedAt === undefined ? '' : dayjs(row.startedAt).format('HH:mm');
      const detailMeta =
        variant === 'detail'
          ? [
              context ?? '',
              startedText === '' ? '' : t('longTask.detail.since', { time: startedText }),
            ]
              .filter((one) => one !== '')
              .join(' · ')
          : undefined;
      const elapsed = elapsedOf(row, now);
      const trail = longTaskTrailOf(row, now);
      const durationText =
        variant === 'detail'
          ? trailText(t, trail)
          : elapsed === null
            ? ''
            : compactDuration(t, elapsed);
      const durationTitle = elapsed === null ? undefined : fullDurationText(t, elapsed);
      return h(LongTaskRow, {
        key: row.id,
        status: row.status,
        headline,
        ...(context === undefined ? {} : { context }),
        ...(contextActionLabel === undefined ? {} : { contextActionLabel }),
        ...(onContextPress === undefined ? {} : { onContextPress }),
        ...(variant === 'detail' ? { layout: 'detail' as const } : {}),
        ...(detailMeta === undefined ? {} : { detailMeta }),
        ...(variant === 'detail'
          ? { planLabel: t('longTask.steps.plan'), stopText: t('longTask.stop.short') }
          : {}),
        ...(onBack === undefined ? {} : { onBack }),
        ...(backLabel === undefined ? {} : { backLabel }),
        ...(variant === 'detail'
          ? {
              detailTitles: {
                intervention: t('longTask.detail.intervention'),
                problem: t('longTask.detail.problem'),
                links: t('longTask.detail.links'),
              },
            }
          : {}),
        ...(step === undefined || step === '' ? {} : { step }),
        ...(needAction === undefined ? {} : { action: needAction }),
        ...(durationText === '' ? {} : { durationText }),
        ...(durationTitle === undefined ? {} : { durationTitle }),
        ...(dot === undefined ? {} : { dot }),
        dotLabel: t(STATE_KEYS[row.status]),
        attemptLabel: (attempt: number) => t('longTask.attempt', { attempt }),
        ...(row.status === 'failed' && row.why !== undefined ? { problem: row.why } : {}),
        ...(variant !== 'detail' || links === undefined ? {} : { links }),
        stepsTitle: t('longTask.steps'),
        ...(row.steps === undefined ? {} : { steps: row.steps }),
        ...(row.history === undefined ? {} : { history: row.history }),
        ...(login === undefined ? {} : { login }),
        ...(bareNeed && onOpenDetail === undefined ? { hint: intervention?.title ?? '' } : {}),
        ...(inlineIntervention === undefined ? {} : { intervention: inlineIntervention }),
        ...(onOpenDetail === undefined ? {} : { onOpenDetail: () => onOpenDetail(row) }),
        ...(stop === undefined ? {} : { stop }),
        ...(row.progress === undefined ? {} : { progress: row.progress }),
        ...(pending.length === 0 ? {} : { pending }),
        progressLabel: t('longTask.progress.label'),
        ...(dense === true ? { dense: true } : {}),
      });
    }),
  );
}
