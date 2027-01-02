import { HEALTH_ROUTE } from '@dsh-workbench/shared/contract/protocol/host-routes';
import { API_PREFIX } from '@dsh-workbench/shared/host-internal/runtime';
import { DIY_LOGS_READ_TOOL, DIY_LOGS_WATCH_TOOL } from '../../unit';
import { rawText } from '@dsh-workbench/shared/host-internal/guards';

export const LOGS_KEY = '__dshDiyLogs';
export const LOGS_CAP = 200;
export const LOGS_TEXT_MAX = 400;
export const LOGS_SHOW = 50;
export const LOGS_LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;

export const LOGS_WATCH_DESCRIPTION = `监听本页控制台（最多 ${String(LOGS_CAP)} 条，单条截 ${String(LOGS_TEXT_MAX)} 字，刷新后消失）。`;
export const LOGS_READ_DESCRIPTION = `读取已收集的控制台记录（最近 ${String(LOGS_SHOW)} 条）；未安装钩子时明确说明，不算作没有报错。`;
export const LOGS_STOP_DESCRIPTION = '停止控制台监听：卸载钩子、清空已收集的记录。';

export const LOGS_ARM_SCRIPT = `(() => {
  const KEY = ${JSON.stringify(LOGS_KEY)};
  const CAP = ${String(LOGS_CAP)};
  const TEXT_MAX = ${String(LOGS_TEXT_MAX)};
  const LEVELS = ${JSON.stringify(LOGS_LEVELS)};
  let buf = window[KEY];
  if (!Array.isArray(buf)) {
    buf = [];
    window[KEY] = buf;
  }
  const textOf = (value) => {
    try {
      if (typeof value === 'string') return value;
      const json = JSON.stringify(value);
      return typeof json === 'string' ? json : String(value);
    } catch (error) {
      return '[unprintable]';
    }
  };
  let hooked = 0;
  for (const level of LEVELS) {
    const current = console[level];
    if (typeof current === 'function' && current.__dshDiy === true) continue;
    const real = typeof current === 'function' ? current.bind(console) : () => {};
    const patched = (...args) => {
      try {
        buf.push({ level, text: args.map(textOf).join(' ').slice(0, TEXT_MAX), at: Date.now() });
        if (buf.length > CAP) buf.splice(0, buf.length - CAP);
      } catch (error) {}
      return real(...args);
    };
    patched.__dshDiy = true;
    patched.__real = typeof current === 'function' ? current : null;
    console[level] = patched;
    hooked += 1;
  }
  return { ok: true, cap: CAP, levels: LEVELS.length, hooked, size: buf.length };
})()`;

export const LOGS_READ_SCRIPT = `(() => {
  const buf = window[${JSON.stringify(LOGS_KEY)}];
  if (!Array.isArray(buf)) return { ok: false, code: 'not-armed', seen: 0, lines: [] };
  return { ok: true, seen: buf.length, lines: buf.slice(-${String(LOGS_CAP)}) };
})()`;

export const LOGS_STOP_SCRIPT = `(() => {
  const KEY = ${JSON.stringify(LOGS_KEY)};
  const LEVELS = ${JSON.stringify(LOGS_LEVELS)};
  const buf = window[KEY];
  const dropped = Array.isArray(buf) ? buf.length : 0;
  let unhooked = 0;
  for (const level of LEVELS) {
    const current = console[level];
    if (typeof current !== 'function' || current.__dshDiy !== true) continue;
    if (typeof current.__real === 'function') console[level] = current.__real;
    else delete console[level];
    unhooked += 1;
  }
  try {
    delete window[KEY];
  } catch (error) {
    window[KEY] = undefined;
  }
  return { ok: true, unhooked, dropped };
})()`;

export const PAGE_PROBE = `(async () => {
  const answer = await fetch('${API_PREFIX}/${HEALTH_ROUTE}').then((one) => one.json()).catch(() => null);
  const root = document.querySelector('[data-wb-root]');
  const where = root === null ? '' : (root.getAttribute('data-wb-where') ?? '');
  const bar = document.querySelector('[data-wb-rightbar]');
  const board = bar === null ? '' : (bar.getAttribute('data-wb-board') ?? '');
  const open = bar === null ? null : bar.hasAttribute('data-wb-open');
  const style = bar === null ? null : getComputedStyle(bar);
  const box = bar === null ? null : bar.getBoundingClientRect();
  const drawn =
    bar !== null &&
    style.visibility !== 'hidden' &&
    style.display !== 'none' &&
    box.width > 0 &&
    box.height > 0;
  return JSON.stringify({
    plugin: answer === null ? null : answer.plugin,
    pid: answer === null ? null : answer.pid,
    url: location.href,
    title: document.title,
    where,
    board,
    open,
    shown: drawn,
  });
})()`;

export interface LogLine {
  readonly level: string;
  readonly text: string;
  readonly at: number;
}

export interface LogsArmRead {
  readonly ok: boolean;
  readonly cap: number;
  readonly levels: number;
  readonly hooked: number;
  readonly size: number;
}

export interface LogsRead {
  readonly ok: boolean;
  readonly code: string;
  readonly seen: number;
  readonly lines: readonly LogLine[];
}

export interface LogsStopRead {
  readonly ok: boolean;
  readonly unhooked: number | null;
  readonly dropped: number;
}

export interface PageProbeRead {
  readonly plugin: string;
  readonly pid: number | null;
  readonly url: string;
  readonly title: string;
  readonly where: string;
  readonly board: string;
  readonly open: boolean | null;
  readonly shown: boolean;
}

function numberOr(raw: Record<string, unknown>, key: string, fallback: number): number {
  const value = raw[key];
  return typeof value === 'number' ? value : fallback;
}

function numberOrNull(raw: Record<string, unknown>, key: string): number | null {
  const value = raw[key];
  return typeof value === 'number' ? value : null;
}

function textOr(raw: Record<string, unknown>, key: string): string {
  return rawText(raw[key]);
}

export function logsArmReadOf(payload: Record<string, unknown> | undefined): LogsArmRead {
  const raw = payload ?? {};
  return {
    ok: raw['ok'] === true,
    cap: numberOr(raw, 'cap', LOGS_CAP),
    levels: numberOr(raw, 'levels', 0),
    hooked: numberOr(raw, 'hooked', 0),
    size: numberOr(raw, 'size', 0),
  };
}

export function logsReadOf(payload: Record<string, unknown> | undefined): LogsRead {
  const raw = payload ?? {};
  const lines = Array.isArray(raw['lines']) ? raw['lines'] : [];
  const kept: LogLine[] = [];
  for (const one of lines) {
    if (typeof one !== 'object' || one === null) continue;
    const record = one as Record<string, unknown>;
    const text = textOr(record, 'text');
    if (text === '') continue;
    const level = textOr(record, 'level');
    kept.push({
      level: level === '' ? 'log' : level,
      text,
      at: numberOr(record, 'at', 0),
    });
  }
  const seen = numberOr(raw, 'seen', kept.length);
  return {
    ok: raw['ok'] === true,
    code: textOr(raw, 'code'),
    seen: Math.max(seen, kept.length),
    lines: kept,
  };
}

export function logsStopReadOf(payload: Record<string, unknown> | undefined): LogsStopRead {
  const raw = payload ?? {};
  return {
    ok: raw['ok'] === true,
    unhooked: numberOrNull(raw, 'unhooked'),
    dropped: numberOr(raw, 'dropped', 0),
  };
}

export function pageProbeReadOf(payload: Record<string, unknown> | undefined): PageProbeRead | undefined {
  if (payload === undefined) return undefined;
  const open = payload['open'];
  return {
    plugin: textOr(payload, 'plugin'),
    pid: numberOrNull(payload, 'pid'),
    url: textOr(payload, 'url'),
    title: textOr(payload, 'title'),
    where: textOr(payload, 'where'),
    board: textOr(payload, 'board'),
    open: typeof open === 'boolean' ? open : null,
    shown: payload['shown'] === true,
  };
}

export function renderLogs(read: LogsRead): string {
  if (!read.ok) {
    return (
      `这一页还没有安装钩子，无法读取控制台。先调用 ${DIY_LOGS_WATCH_TOOL}，` +
      `执行要观察的操作，再调用 ${DIY_LOGS_READ_TOOL}。`
    );
  }
  if (read.lines.length === 0) {
    return '钩子已安装，但这一页到现在一条 console.* 记录都没有。';
  }
  const shown = read.lines.slice(-LOGS_SHOW);
  const more =
    read.seen > shown.length ? `（共 ${String(read.seen)} 条，这里只列最近 ${String(shown.length)} 条）` : '';
  return [
    `这一页最近 ${String(shown.length)} 条控制台${more}：`,
    ...shown.map((one) => `[${one.level}] ${one.text}`),
  ].join('\n');
}
