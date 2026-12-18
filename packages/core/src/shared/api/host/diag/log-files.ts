import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const LOG_TAIL_DEFAULT_BYTES = 64 * 1024;
export const LOG_TAIL_MAX_BYTES = 256 * 1024;
export const LOG_LINES_DEFAULT = 80;
export const LOG_LINES_MAX = 300;
export const LOG_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface LogFileEntry {
  readonly name: string;
  readonly bytes: number;
  readonly at: number;
}

export interface LogReadOptions {
  readonly tailBytes?: number | undefined;
  readonly grep?: string | undefined;
  readonly lines?: number | undefined;
}

export type LogRead =
  | {
      readonly ok: true;
      readonly bytes: number;
      readonly read: number;
      readonly lines: readonly string[];
      readonly matched: number;
      readonly returned: number;
      readonly truncatedBytes: boolean;
      readonly truncatedLines: boolean;
    }
  | { readonly ok: false; readonly problem: string };

function clampNumber(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.max(1, Math.floor(value)), max);
}

export function clampTail(bytes: number | undefined): number {
  return clampNumber(bytes, LOG_TAIL_DEFAULT_BYTES, LOG_TAIL_MAX_BYTES);
}

export function clampLines(lines: number | undefined): number {
  return clampNumber(lines, LOG_LINES_DEFAULT, LOG_LINES_MAX);
}

export function listLogFiles(dir: string, pattern: RegExp, limit = 50): readonly LogFileEntry[] {
  if (!existsSync(dir)) return [];
  const out: LogFileEntry[] = [];
  for (const name of readdirSync(dir)) {
    if (!pattern.test(name)) continue;
    const stat = statSync(join(dir, name));
    if (!stat.isFile()) continue;
    out.push({ name, bytes: stat.size, at: stat.mtimeMs });
  }
  out.sort((left, right) => right.at - left.at || right.name.localeCompare(left.name));
  return out.slice(0, limit);
}

function linesOf(text: string, dropped: boolean): string[] {
  const split = text.split('\n');
  const kept = dropped ? split.slice(1) : split;
  return kept.length > 0 && kept[kept.length - 1] === '' ? kept.slice(0, -1) : kept;
}

export function readLogHead(dir: string, name: string, bytes = 4096): string {
  if (!LOG_FILE_NAME.test(name) || name === '.' || name === '..') return '';
  const path = join(dir, name);
  if (!existsSync(path)) return '';
  const fd = openSync(path, 'r');
  const buffer = Buffer.alloc(bytes);
  let got: number;
  try {
    got = readSync(fd, buffer, 0, bytes, 0);
  } finally {
    closeSync(fd);
  }
  return buffer.subarray(0, got).toString('utf8');
}

export function readLogTail(dir: string, name: string, options: LogReadOptions = {}): LogRead {
  if (!LOG_FILE_NAME.test(name) || name === '.' || name === '..') {
    return { ok: false, problem: '文件名不合法；只能用上一步列出的文件名。' };
  }
  const path = join(dir, name);
  if (!existsSync(path)) {
    return { ok: false, problem: '这份日志已经不在：可能被轮转或清理了，重新列一次。' };
  }
  const stat = statSync(path);
  const from = Math.max(0, stat.size - clampTail(options.tailBytes));
  const length = stat.size - from;
  const buffer = Buffer.alloc(length);
  const fd = openSync(path, 'r');
  let got: number;
  try {
    got = readSync(fd, buffer, 0, length, from);
  } finally {
    closeSync(fd);
  }
  const all = linesOf(buffer.subarray(0, got).toString('utf8'), from > 0);
  const needle = (options.grep ?? '').trim().toLowerCase();
  const hit = needle === '' ? all : all.filter((one) => one.toLowerCase().includes(needle));
  const limit = clampLines(options.lines);
  return {
    ok: true,
    bytes: stat.size,
    read: length,
    lines: hit.slice(Math.max(0, hit.length - limit)),
    matched: hit.length,
    returned: Math.min(hit.length, limit),
    truncatedBytes: from > 0,
    truncatedLines: hit.length > limit,
  };
}
