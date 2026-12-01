import dayjs from 'dayjs';
import type { LongTaskTrail, Translate } from '@dsh-workbench/shared';

export function fullDurationText(t: Translate, ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return t('longTask.duration.hourMin', { h: hours, m: minutes });
  if (minutes > 0) return t('longTask.duration.minSec', { m: minutes, s: seconds });
  return t('longTask.duration.sec', { s: seconds });
}

export function compactDuration(t: Translate, ms: number): string {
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

export function trailText(t: Translate, trail: LongTaskTrail | null): string {
  if (trail === null) return '';
  const compact = compactDuration(t, trail.ms);
  if (trail.kind === 'running' || trail.kind === 'waiting') return compact;
  return trail.ms < 60_000 ? t('longTask.duration.justNow') : t('longTask.time.ended', { d: compact });
}

export function elapsedOf(
  row: { readonly status: string; readonly startedAt?: string | undefined; readonly at?: string | undefined },
  live: boolean,
  now: number,
): number | null {
  const started = row.startedAt === undefined ? Number.NaN : dayjs(row.startedAt).valueOf();
  const ended = live ? now : dayjs(row.at).valueOf();
  return Number.isFinite(started) && Number.isFinite(ended) && ended >= started ? ended - started : null;
}
