import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isTestSource, moduleSourceFilesOf, sourceFilesOf } from '../files.mjs';
import { scopedModulePackages } from '../scope.mjs';

let root = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-module-tools-files-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function put(rel, body = '') {
  const full = join(root, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, body);
}

function rels(dir, options = {}) {
  return sourceFilesOf(dir, options)
    .map((file) => file.slice(root.length + 1).split('\\').join('/'))
    .sort();
}

describe('模块工具的共享 walker', () => {
  it('默认跳过 node_modules / dist，只取 ts / tsx', () => {
    put('src/a.ts');
    put('src/b.tsx');
    put('src/c.css');
    put('src/node_modules/dep/index.ts');
    put('src/dist/out.ts');
    expect(rels(join(root, 'src'))).toEqual(['src/a.ts', 'src/b.tsx']);
  });

  it('skipDirs 与 skipTests 可显式指定：源码判据缺省不含测试', () => {
    put('src/a.ts');
    put('src/a.test.ts');
    put('src/deep/b.test.tsx');
    put('src/__tests__/c.ts');
    put('src/node_modules/x.ts');
    expect(rels(join(root, 'src'), { skipDirs: ['__tests__', 'node_modules'], skipTests: true })).toEqual([
      'src/a.ts',
    ]);
  });

  it('extensions 支持扩展名集合；null 表示不过滤', () => {
    put('pkg/a.ts');
    put('pkg/a.css');
    put('pkg/a.js');
    put('pkg/README.md');
    put('pkg/coverage/report.txt');
    expect(
      rels(join(root, 'pkg'), { extensions: new Set(['.ts', '.css', '.js']), skipDirs: ['node_modules', 'dist'] }),
    ).toEqual(['pkg/a.css', 'pkg/a.js', 'pkg/a.ts']);
    expect(
      rels(join(root, 'pkg'), {
        extensions: null,
        skipDirs: ['node_modules', 'dist', 'coverage'],
      }),
    ).toEqual(['pkg/README.md', 'pkg/a.css', 'pkg/a.js', 'pkg/a.ts']);
  });

  it('目录不存在时返回空表', () => {
    expect(sourceFilesOf(join(root, 'missing'))).toEqual([]);
  });

  it('isTestSource 识别 __tests__ 目录与 .test.* 文件', () => {
    expect(isTestSource('src/__tests__/a.ts')).toBe(true);
    expect(isTestSource('src\\__tests__\\a.ts')).toBe(true);
    expect(isTestSource('src/a.test.tsx')).toBe(true);
    expect(isTestSource('src/a.test.mts')).toBe(true);
    expect(isTestSource('src/a.ts')).toBe(false);
    expect(isTestSource('src/testing/a.ts')).toBe(false);
  });

  it('moduleSourceFilesOf 只看包内 src，跳过测试 / 依赖 / 根与 dist', () => {
    put('pkg/src/a.ts');
    put('pkg/src/a.test.ts');
    put('pkg/src/__tests__/b.ts');
    put('pkg/src/node_modules/x.ts');
    put('pkg/vitest.config.ts');
    put('pkg/dist/out.ts');
    expect(moduleSourceFilesOf(join(root, 'pkg'))).toEqual([join(root, 'pkg', 'src', 'a.ts')]);
  });
});

describe('scopedModulePackages 一条发现 + scope', () => {
  it('按 workspace 找模块包，再用 scope 过滤', () => {
    mkdirSync(join(root, 'modules', 'a'), { recursive: true });
    mkdirSync(join(root, 'modules', 'b'), { recursive: true });
    writeFileSync(join(root, 'pnpm-workspace.yaml'), ['packages:', '  - "modules/*"'].join('\n') + '\n');
    writeFileSync(join(root, 'modules', 'a', 'package.json'), JSON.stringify({ name: '@demo/a', dsh: { workbench: { unit: 'a' } } }));
    writeFileSync(join(root, 'modules', 'b', 'package.json'), JSON.stringify({ name: '@demo/b', dsh: { workbench: { unit: 'b' } } }));
    const all = scopedModulePackages({ root }).map((pkg) => pkg.manifest.name).sort();
    expect(all).toEqual(['@demo/a', '@demo/b']);
    const one = scopedModulePackages({ root, scope: new Set(['@demo/b']) }).map((pkg) => pkg.manifest.name);
    expect(one).toEqual(['@demo/b']);
  });
});
