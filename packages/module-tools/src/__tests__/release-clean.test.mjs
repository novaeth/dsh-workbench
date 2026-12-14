import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { prepareCleanBuild } from '../release/clean.mjs';

const roots = [];

function moduleDir() {
  const root = mkdtempSync(join(tmpdir(), 'wb-clean-'));
  roots.push(root);
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist', 'host.js'), 'built');
  writeFileSync(join(root, 'client.js'), 'built');
  writeFileSync(join(root, 'keep.txt'), 'keep');
  writeFileSync(join(root, '.gitignore'), '/dist\nclient.js\n');
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('release --gate 的清产物', () => {
  it('gitignore 命中才清，失败能还原', () => {
    const root = moduleDir();
    const clean = prepareCleanBuild(root);
    expect(existsSync(join(root, 'dist'))).toBe(false);
    expect(existsSync(join(root, 'client.js'))).toBe(false);
    expect(existsSync(join(root, 'keep.txt'))).toBe(true);
    expect(clean.moved).toEqual(['dist', 'client.js']);
    clean.restore();
    expect(existsSync(join(root, 'dist', 'host.js'))).toBe(true);
    expect(existsSync(join(root, 'client.js'))).toBe(true);
  });

  it('没被 gitignore 的产物不动；成功时备份删掉', () => {
    const root = moduleDir();
    writeFileSync(join(root, '.gitignore'), '/dist\n');
    const clean = prepareCleanBuild(root);
    expect(existsSync(join(root, 'dist'))).toBe(false);
    expect(existsSync(join(root, 'client.js'))).toBe(true);
    clean.done();
    expect(existsSync(join(root, 'dist'))).toBe(false);
  });
});
