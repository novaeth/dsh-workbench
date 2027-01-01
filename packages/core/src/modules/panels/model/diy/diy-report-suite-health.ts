import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);
import type { UnitHealth } from '@/kernel/host/unit-health';

export interface SuiteHealth {
  readonly state: 'ok' | 'failed' | 'absent';
  readonly reason?: string;
}

export function healthOf(options: {
  readonly health: UnitHealth | undefined;
  readonly unit: string;
  readonly installed: boolean;
}): SuiteHealth {
  const { health, unit, installed } = options;
  const refused = health?.refusalOf(unit);
  if (refused !== undefined) return { state: 'failed', reason: refused.reasons.join('；') };
  const failed = health?.failureOf(unit);
  if (failed !== undefined) return { state: 'failed', reason: failed };
  if (health?.declaredOf(unit) === true) return { state: 'ok' };
  return {
    state: 'absent',
    reason: installed ? '工作台尚未读取它的声明；新安装的模块需要重启一次工作台' : '尚未安装',
  };
}

export function healthText(health: SuiteHealth): string {
  if (health.state === 'ok') return '正常';
  if (health.state === 'failed') return `失败（${health.reason ?? '（未提供原因）'}）`;
  return `尚未就绪（${health.reason ?? '状态未知'}）`;
}

export function ageText(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 10) return '刚刚';
  if (seconds < 60) return `${String(seconds)} 秒前`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)} 分钟前`;
  return `${String(Math.round(minutes / 60))} 小时前`;
}

export function stampOf(at: number): string {
  return `${dayjs(at).utc().format('HH:mm:ss')}Z`;
}
