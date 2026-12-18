import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LOG_LINES_MAX,
  LOG_TAIL_MAX_BYTES,
  clampLines,
  clampTail,
  listLogFiles,
  readLogTail,
} from '../diag/log-files';

let SCRATCH = '';

beforeEach(() => {
  SCRATCH = mkdtempSync(join(tmpdir(), 'wb-log-files-'));
});

afterEach(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

function fileOf(name: string, text: string, at?: number): string {
  const path = join(SCRATCH, name);
  writeFileSync(path, text);
  if (at !== undefined) utimesSync(path, at / 1000, at / 1000);
  return path;
}

describe('日志读取：尾部、截断、grep', () => {
  it('★ 目录不在就是空表，不抛', () => {
    expect(listLogFiles(join(SCRATCH, 'nope'), /^x/)).toEqual([]);
  });

  it('★ 按模式过滤，新的在前', () => {
    fileOf('run-1.log', 'a', 1_000);
    fileOf('run-2.log', 'b', 2_000);
    fileOf('other.log', 'c', 3_000);

    expect(listLogFiles(SCRATCH, /^run-/u).map((one) => one.name)).toEqual(['run-2.log', 'run-1.log']);
  });

  it('★ 同一毫秒落盘时按名字里的时间倒排，不靠目录顺序', () => {
    fileOf('run-20261213T023433691Z-1-1.log', 'a', 1_000);
    fileOf('run-20261213T030000000Z-2-2.log', 'b', 1_000);

    expect(listLogFiles(SCRATCH, /^run-/u).map((one) => one.name)).toEqual([
      'run-20261213T030000000Z-2-2.log',
      'run-20261213T023433691Z-1-1.log',
    ]);
  });

  it('★ 只读末尾：丢掉被截断的半行，并标出截断', () => {
    const body = 'line-1\nline-2\nline-3\n';
    fileOf('tail.log', body);
    const read = readLogTail(SCRATCH, 'tail.log', { tailBytes: 10 });

    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.truncatedBytes).toBe(true);
    expect(read.read).toBe(10);
    expect(read.lines.at(-1)).toBe('line-3');
    expect(read.lines.every((one) => one.startsWith('line-'))).toBe(true);
  });

  it('★ grep 不区分大小写；匹配行多于上限时截断并计数', () => {
    fileOf('grep.log', ['ERR_A', 'ok', 'err_b', 'OK', 'error_c'].join('\n'));
    const read = readLogTail(SCRATCH, 'grep.log', { grep: 'err', lines: 2 });

    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.matched).toBe(3);
    expect(read.returned).toBe(2);
    expect(read.truncatedLines).toBe(true);
    expect(read.lines).toEqual(['err_b', 'error_c']);
  });

  it('★ 空文件读成空行表，不是假错误', () => {
    fileOf('empty.log', '');
    const read = readLogTail(SCRATCH, 'empty.log');

    expect(read).toEqual({
      ok: true,
      bytes: 0,
      read: 0,
      lines: [],
      matched: 0,
      returned: 0,
      truncatedBytes: false,
      truncatedLines: false,
    });
  });

  it('★ 文件名必须是单段：路径分隔与 .. 都不收', () => {
    expect(readLogTail(SCRATCH, '../secret.log').ok).toBe(false);
    expect(readLogTail(SCRATCH, '/etc/passwd').ok).toBe(false);
    expect(readLogTail(SCRATCH, 'missing.log').ok).toBe(false);
  });

  it('★ 上限收口：默认值与硬上限', () => {
    expect(clampTail(undefined)).toBe(64 * 1024);
    expect(clampTail(10 ** 9)).toBe(LOG_TAIL_MAX_BYTES);
    expect(clampLines(0)).toBe(80);
    expect(clampLines(10 ** 6)).toBe(LOG_LINES_MAX);
  });
});
