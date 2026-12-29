import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MarketIndexEntry } from '../../../../contract/protocol/market-index.js';
import { marketIndexDirOf } from '../market-index-parse.js';
import { publishedEntryOf, readPublishedMarket } from '../read-market-worktree.js';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function worktreeOf(): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-read-market-'));
  roots.push(root);
  return root;
}

function entryOf(name: string, version: string): MarketIndexEntry {
  return { name, versions: [{ version, source: { type: 'npm' } }] };
}

function writeEntry(worktree: string, dir: string, entry: MarketIndexEntry): void {
  const file = join(worktree, dir, `${entry.name}.json`);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify(entry));
}

function writeLegacy(worktree: string, entries: readonly MarketIndexEntry[]): void {
  writeFileSync(join(worktree, 'market.json'), JSON.stringify({ format: 1, plugins: entries }));
}

describe('marketIndexDirOf', () => {
  it('去空白、空串取默认目录、去掉首尾斜杠', () => {
    expect(marketIndexDirOf(undefined)).toBe('market');
    expect(marketIndexDirOf('')).toBe('market');
    expect(marketIndexDirOf('   ')).toBe('market');
    expect(marketIndexDirOf('///')).toBe('market');
    expect(marketIndexDirOf('  index  ')).toBe('index');
    expect(marketIndexDirOf('/index/')).toBe('index');
    expect(marketIndexDirOf('//a/b//')).toBe('a/b');
  });
});

describe('readPublishedMarket', () => {
  it('合法 entry 目录组装出索引与归一后的路径', () => {
    const worktree = worktreeOf();
    writeEntry(worktree, 'market', entryOf('@scope/module-x', '0.1.0'));
    const published = readPublishedMarket({ worktree, sourcePath: undefined });
    expect(published.indexPath).toBe('market');
    expect(published.problems).toEqual([]);
    expect(published.index?.plugins.map((one) => one.name)).toEqual(['@scope/module-x']);
  });

  it('空 entry 目录不回退 legacy', () => {
    const worktree = worktreeOf();
    mkdirSync(join(worktree, 'market'), { recursive: true });
    writeLegacy(worktree, [entryOf('@scope/legacy', '0.1.0')]);
    const published = readPublishedMarket({ worktree, sourcePath: undefined });
    expect(published.index).toEqual({ format: 1, plugins: [] });
    expect(published.problems).toEqual([]);
  });

  it('没有 entry 目录时读 legacy market.json', () => {
    const worktree = worktreeOf();
    writeLegacy(worktree, [entryOf('@scope/legacy', '0.1.0')]);
    const published = readPublishedMarket({ worktree, sourcePath: undefined });
    expect(published.index?.plugins.map((one) => one.name)).toEqual(['@scope/legacy']);
    expect(published.problems).toEqual([]);
  });

  it('没有 entry 目录也没有 legacy：index undefined 且 problems 为空', () => {
    const worktree = worktreeOf();
    const published = readPublishedMarket({ worktree, sourcePath: undefined });
    expect(published.index).toBeUndefined();
    expect(published.problems).toEqual([]);
  });

  it('坏条目进入 problems 且不产出索引', () => {
    const worktree = worktreeOf();
    mkdirSync(join(worktree, 'market'), { recursive: true });
    writeFileSync(join(worktree, 'market', 'broken.json'), '{');
    const published = readPublishedMarket({ worktree, sourcePath: undefined });
    expect(published.index).toBeUndefined();
    expect(published.problems.map((one) => one.kind)).toEqual(['not-json']);
    expect(published.problems[0]?.at).toBe('broken.json');
  });

  it('legacy 解析失败进入 problems 且不产出索引', () => {
    const worktree = worktreeOf();
    writeFileSync(join(worktree, 'market.json'), JSON.stringify({ format: 2, plugins: [] }));
    const published = readPublishedMarket({ worktree, sourcePath: undefined });
    expect(published.index).toBeUndefined();
    expect(published.problems.map((one) => one.kind)).toEqual(['format']);
  });

  it('sourcePath 按归一后的目录读取', () => {
    const worktree = worktreeOf();
    writeEntry(worktree, 'custom', entryOf('@scope/custom', '0.1.0'));
    for (const sourcePath of ['custom', '  custom  ', '/custom/', '//custom//']) {
      const published = readPublishedMarket({ worktree, sourcePath });
      expect(published.indexPath).toBe('custom');
      expect(published.index?.plugins.map((one) => one.name)).toEqual(['@scope/custom']);
    }
    writeEntry(worktree, 'market', entryOf('@scope/default', '0.1.0'));
    for (const sourcePath of ['', '   ', '///']) {
      const published = readPublishedMarket({ worktree, sourcePath });
      expect(published.indexPath).toBe('market');
      expect(published.index?.plugins.map((one) => one.name)).toEqual(['@scope/default']);
    }
  });
});

describe('publishedEntryOf', () => {
  it('缺索引或找不到名字都给 undefined，找到时按名字返回条目', () => {
    const entry = entryOf('@scope/module-x', '0.1.0');
    expect(publishedEntryOf(undefined, '@scope/module-x')).toBeUndefined();
    expect(publishedEntryOf({ format: 1, plugins: [entry] }, '@scope/other')).toBeUndefined();
    expect(publishedEntryOf({ format: 1, plugins: [entry] }, '@scope/module-x')).toEqual(entry);
  });
});
