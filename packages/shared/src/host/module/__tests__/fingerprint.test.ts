import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { artifactDigestOf, artifactDigestsOf, sourceDigestOf } from '../fingerprint.js';

const roots: string[] = [];

function moduleDir(manifest: Record<string, unknown> = { name: '@t/demo', version: '1.0.0', author: 'ada' }): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-fp-'));
  roots.push(root);
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'tests'), { recursive: true });
  mkdirSync(join(root, 'dist', 'nested'), { recursive: true });
  writeFileSync(join(root, 'src', 'host.ts'), 'export const a = 1;\n');
  writeFileSync(join(root, 'tests', 'host.test.ts'), 'ok\n');
  writeFileSync(join(root, 'tsconfig.json'), '{"compilerOptions":{}}\n');
  writeFileSync(join(root, 'dist', 'host.js'), 'built\n');
  writeFileSync(join(root, 'dist', 'nested', 'extra.js'), 'extra\n');
  writeFileSync(join(root, 'client.js'), 'built\n');
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest));
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('模块指纹：同一张规则表，按 purpose 取文件集', () => {
  it('gate：源码收 src/tests/配置，manifest 归一化忽略 version/author', () => {
    const root = moduleDir();
    const before = sourceDigestOf(root, 'gate');
    writeFileSync(join(root, 'tests', 'host.test.ts'), 'changed\n');
    const changedTest = sourceDigestOf(root, 'gate');
    expect(changedTest).not.toBe(before);
    expect(sourceDigestOf(root, 'dist')).toBe(sourceDigestOf(root, 'dist'));
    writeFileSync(join(root, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}\n');
    expect(sourceDigestOf(root, 'gate')).not.toBe(changedTest);

    const bumped = moduleDir({ name: '@t/demo', version: '2.0.0', author: 'bob' });
    const base = moduleDir();
    expect(sourceDigestOf(bumped, 'gate')).toBe(sourceDigestOf(base, 'gate'));
    expect(sourceDigestOf(bumped, 'gate')).not.toBe(sourceDigestOf(base, 'dist'));
  });

  it('dist：源码只看 src，manifest 原样比较 version/author', () => {
    const root = moduleDir();
    const before = sourceDigestOf(root, 'dist');
    writeFileSync(join(root, 'tests', 'host.test.ts'), 'changed\n');
    writeFileSync(join(root, 'tsconfig.json'), '{"changed":true}\n');
    expect(sourceDigestOf(root, 'dist')).toBe(before);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@t/demo', version: '2.0.0', author: 'ada' }));
    expect(sourceDigestOf(root, 'dist')).not.toBe(before);
  });

  it('产物：gate 看整棵 dist 与 client.js，dist 只盯 dist/host.js 与 client.js', () => {
    const root = moduleDir();
    const gateBefore = artifactDigestOf(root, 'gate');
    const distBefore = artifactDigestOf(root, 'dist');
    expect(Object.keys(artifactDigestsOf(root, 'dist'))).toEqual(['dist/host.js', 'client.js']);
    expect(Object.keys(artifactDigestsOf(root, 'gate')).sort()).toEqual(['client.js', 'dist/host.js', 'dist/nested/extra.js']);

    writeFileSync(join(root, 'dist', 'nested', 'extra.js'), 'changed\n');
    expect(artifactDigestOf(root, 'gate')).not.toBe(gateBefore);
    expect(artifactDigestOf(root, 'dist')).toBe(distBefore);

    writeFileSync(join(root, 'dist', 'host.js'), 'rebuilt\n');
    expect(artifactDigestOf(root, 'dist')).not.toBe(distBefore);
  });

  it('缺 dist 与 client.js 时不抛错；空目录给稳定的空摘要', () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-fp-empty-'));
    roots.push(root);
    writeFileSync(join(root, 'package.json'), '{"name":"@t/empty"}');
    expect(artifactDigestsOf(root, 'gate')).toEqual({});
    expect(artifactDigestsOf(root, 'dist')).toEqual({});
    expect(artifactDigestOf(root, 'gate')).toMatch(/^[0-9a-f]{64}$/);
    expect(sourceDigestOf(root, 'gate')).toMatch(/^[0-9a-f]{64}$/);
  });
});
