import type {
  LongTaskProgress,
  LongTaskStatus,
  LongTaskStepRow,
  ShellLongTaskRow,
  Translate,
} from '@dsh-workbench/shared';
import { longTaskProgressIsValid, pathBase } from '@dsh-workbench/shared';
import type { ProgressBarTone } from '@dsh-workbench/shared';

export const DETAIL_STATE_KEYS: Readonly<Record<LongTaskStatus, string>> = {
  running: 'longTask.state.running',
  stopping: 'longTask.state.stopping',
  'needs-human': 'longTask.state.needsHuman',
  'needs-login': 'longTask.state.needsLogin',
  stopped: 'longTask.state.stopped',
  ok: 'longTask.state.ok',
  failed: 'longTask.state.failed',
};

export function detailHeadlineOf(row: ShellLongTaskRow): string {
  return [row.headline, row.target, row.step].find((one) => one !== undefined && one.trim() !== '') ?? row.id;
}

export function detailAttemptOf(row: ShellLongTaskRow): number | undefined {
  let attempt: number | undefined;
  for (const step of row.history ?? []) {
    if (step.attempt !== undefined && (attempt === undefined || step.attempt > attempt)) attempt = step.attempt;
  }
  return attempt;
}

export function detailMetaOf(row: ShellLongTaskRow, t: Translate, startedAt: string): readonly string[] {
  const attempt = detailAttemptOf(row);
  return [
    pathBase(row.workspace) || row.workspace,
    row.unit,
    attempt === undefined ? '' : t('longTask.attempt', { attempt }),
    startedAt,
    row.session === undefined || row.session.trim() === '' ? '' : t('longTask.detail.session', { name: row.session }),
  ].filter((one) => one !== '');
}

export function detailPendingOf(row: ShellLongTaskRow): readonly string[] {
  const seen = new Set(
    (row.history ?? []).map((step) => step.stepId).filter((id) => id !== undefined),
  );
  return (row.plan ?? []).filter((step) => !seen.has(step.id)).map((step) => step.title ?? step.id);
}

export function detailProgressOf(row: ShellLongTaskRow): LongTaskProgress | undefined {
  return row.progress !== undefined && longTaskProgressIsValid(row.progress) ? row.progress : undefined;
}

export function detailProgressToneOf(status: LongTaskStatus): ProgressBarTone {
  if (status === 'ok') return 'ok';
  if (status === 'failed') return 'bad';
  if (status === 'stopped' || status === 'stopping') return 'neutral';
  if (status === 'needs-human' || status === 'needs-login') return 'warn';
  return 'busy';
}

export function detailStepDotOf(
  step: LongTaskStepRow,
  live: boolean,
  last: boolean,
): 'done' | 'ongoing' | 'error' | 'idle' | 'warning' {
  if (step.kind === 'start') return live && last ? 'ongoing' : 'idle';
  if (step.kind === 'succeed') return 'done';
  if (step.kind === 'fail') return 'error';
  if (step.kind === 'warn') return 'warning';
  return 'idle';
}
