import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { commandNamesIn } from '../npm/plugin-dir.js';

let dirs: string[] = [];

function fixture(names: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-plugin-dir-'));
  dirs.push(dir);
  for (const name of names) writeFileSync(join(dir, name), '');
  return dir;
}

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

describe('commandNamesIn', () => {
  it('列出 .js 命令名、去掉 index 与下划线前缀并排序', () => {
    const dir = fixture(['zeta.js', 'alpha.js', 'index.js', '_helper.js', 'readme.txt']);
    expect(commandNamesIn(dir)).toEqual(['alpha', 'zeta']);
  });

  it('跳过声明与测试文件仅按选项生效', () => {
    const dir = fixture(['alpha.js', 'beta.test.js', 'gamma.d.js']);
    expect(commandNamesIn(dir)).toEqual(['alpha', 'beta.test', 'gamma.d']);
    expect(commandNamesIn(dir, { skipTestAndDeclaration: true })).toEqual(['alpha']);
  });
});
