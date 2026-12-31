import { describe, expect, it } from 'vitest';
import { esmEntryCandidatesOf, exportPathsOf, requireEntryOf, typesEntryOf } from '../package-entry.js';

describe('package-entry manifest 入口读法', () => {
  it('exportPathsOf 递归收集 exports 字符串叶子（字符串 / 数组 / 条件对象 / 子路径）', () => {
    expect(exportPathsOf({ exports: './index.js' })).toEqual(['./index.js']);
    expect(exportPathsOf({ exports: ['./a.js', './b.js'] })).toEqual(['./a.js', './b.js']);
    expect(
      exportPathsOf({
        exports: {
          '.': { import: './dist/host.js', types: './dist/host.d.ts' },
          './client': './client.js',
        },
      }),
    ).toEqual(['./dist/host.js', './dist/host.d.ts', './client.js']);
    expect(exportPathsOf({})).toEqual([]);
    expect(exportPathsOf(null)).toEqual([]);
  });

  it('esmEntryCandidatesOf 按 import → node → module → default 取根条件，数组展开', () => {
    expect(esmEntryCandidatesOf({ exports: { '.': './dist/host.js' } })).toEqual(['./dist/host.js']);
    expect(
      esmEntryCandidatesOf({
        exports: { '.': { types: './a.d.ts', import: './a.mjs', default: './a.js' } },
      }),
    ).toEqual(['./a.mjs']);
    expect(
      esmEntryCandidatesOf({
        exports: { '.': { require: './a.cjs', default: ['./missing.js', './fallback.js'] } },
      }),
    ).toEqual(['./missing.js', './fallback.js']);
    expect(esmEntryCandidatesOf({ module: './dist/m.js', main: './dist/index.js' })).toEqual([
      './dist/m.js',
      './dist/index.js',
    ]);
    expect(esmEntryCandidatesOf({ main: './dist/index.js' })).toEqual(['./dist/index.js']);
  });

  it('exports 有子路径但没有根入口时不回退 main；没有声明入口时为空', () => {
    expect(esmEntryCandidatesOf({ exports: { './client': './client.js' }, main: './index.js' })).toEqual([]);
    expect(esmEntryCandidatesOf({})).toEqual([]);
    expect(esmEntryCandidatesOf({ exports: { node: './index.js' } })).toEqual(['./index.js']);
  });

  it('requireEntryOf 取 require 条件、回退 main；typesEntryOf 取根 types、回退顶层 types', () => {
    expect(requireEntryOf({ exports: { '.': { import: './a.mjs', require: './a.cjs' } } })).toBe('./a.cjs');
    expect(requireEntryOf({ main: './index.cjs' })).toBe('./index.cjs');
    expect(requireEntryOf({ exports: { '.': { import: './a.mjs' } } })).toBeUndefined();
    expect(typesEntryOf({ exports: { '.': { types: './dist/a.d.ts', import: './a.mjs' } } })).toBe('./dist/a.d.ts');
    expect(typesEntryOf({ exports: { types: './dist/b.d.ts' } })).toBe('./dist/b.d.ts');
    expect(typesEntryOf({ types: './dist/c.d.ts' })).toBe('./dist/c.d.ts');
    expect(typesEntryOf({})).toBeUndefined();
  });
});
