import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  isWorkbenchModule,
  modulePackProblems,
  packResultOf,
  publishPackProblems,
  safePackPath,
} from '../support/pack-files.mjs';

const roots = [];

function probeDir(files = []) {
  const root = mkdtempSync(join(tmpdir(), 'wb-pack-'));
  roots.push(root);
  for (const file of files) {
    const target = join(root, file);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, 'x');
  }
  return root;
}

const manifestOf = (extra = {}) => ({
  name: '@demo/probe',
  version: '0.1.0',
  files: ['dist', 'client.js', 'CHANGELOG.md'],
  exports: { '.': './dist/host.js', './client': './client.js' },
  dsh: { workbench: { unit: 'probe' } },
  ...extra,
});

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('pack-files', () => {
  it('解析 npm pack 输出并规范路径', () => {
    const result = packResultOf(
      'noise\n[{"files":[{"path":"dist/host.js"},{"path":"./client.js"}],"entryCount":2,"size":20,"unpackedSize":40}]',
    );
    expect(result).toEqual({
      files: ['dist/host.js', 'client.js'],
      entryCount: 2,
      size: 20,
      unpackedSize: 40,
    });
    expect(() => packResultOf('no json')).toThrow('没有输出 JSON');
    expect(() => packResultOf('[]')).toThrow('未列出包内容');
  });

  it('识别模块包并校验必需 / 禁运 / 声明项 / 导出', () => {
    expect(isWorkbenchModule(manifestOf())).toBe(true);
    expect(isWorkbenchModule({ name: 'plain' })).toBe(false);

    const files = ['dist/host.js', 'client.js', 'package.json', 'CHANGELOG.md'];
    expect(modulePackProblems(manifestOf(), files)).toEqual([]);

    const missing = modulePackProblems(manifestOf(), ['package.json']);
    expect(missing.join('；')).toContain('包中缺少 dist/host.js / client.js / CHANGELOG.md');

    const leaked = modulePackProblems(
      manifestOf({ files: undefined }),
      [...files, 'src/a.ts', 'template-x/a.md', '.npmrc', '.env.local'],
    );
    expect(leaked.join('；')).toContain('包中包含了不应发布的文件');

    const bundled = manifestOf({ dsh: { workbench: { unit: 'probe' }, bundle: { patch: './cordis.patch.yml' } } });
    expect(modulePackProblems(bundled, files).join('；')).toContain('cordis.patch.yml');
    expect(modulePackProblems(bundled, [...files, 'cordis.patch.yml'])).toEqual([]);

    const declared = manifestOf({ files: ['dist', 'client.js', 'CHANGELOG.md', 'assets', 'images/**/*.png'] });
    expect(modulePackProblems(declared, [...files, 'assets/a.txt']).join('；')).toContain('images/**/*.png');
    expect(modulePackProblems(declared, [...files, 'assets/a.txt', 'images/logo.png'])).toEqual([]);

    const exportBroken = manifestOf({ exports: { '.': './dist/host.js', './x': './missing.js' } });
    expect(modulePackProblems(exportBroken, files).join('；')).toContain('exports 中的 missing.js');
  });

  it('拒绝越出包根的清单路径', () => {
    expect(safePackPath('dist/host.js')).toBe('dist/host.js');
    expect(safePackPath('./client.js')).toBe('client.js');
    expect(safePackPath('../x.txt')).toBeUndefined();
    expect(safePackPath('/abs/x.txt')).toBeUndefined();
    expect(safePackPath('assets//x.txt')).toBeUndefined();
    expect(safePackPath('assets\\x.txt')).toBeUndefined();
    expect(safePackPath('C:/x.txt')).toBeUndefined();
  });

  it('普通包保留模板目录检查；模块包把模板判为泄漏', () => {
    const root = probeDir(['template-a/keep.txt', 'README.md', 'assets/data.json', 'x.tpl']);
    const files = ['README.md', 'assets/data.json', 'dist/host.js', 'client.js', 'package.json', 'CHANGELOG.md'];
    const plain = { name: 'plain', files: ['assets/**/*.json'] };
    expect(publishPackProblems({ root, manifest: plain, files }).join('；')).toContain('模板目录 template-a/');
    expect(
      publishPackProblems({
        root,
        manifest: { ...plain, files: ['assets/**/*.json', 'template-a'] },
        files: [...files, 'template-a/keep.txt'],
      }).join('；'),
    ).toBe('');
    const withReadmeMissing = { ...plain, files: ['assets/**/*.json', 'template-a'] };
    expect(
      publishPackProblems({ root, manifest: withReadmeMissing, files: ['assets/data.json', 'x.tpl'] }).join('；'),
    ).toContain('README.md');

    const moduleRoot = probeDir(['template-a/keep.txt', 'README.md']);
    const moduleManifest = manifestOf({ files: ['dist', 'client.js', 'CHANGELOG.md', 'template-a'] });
    const moduleProblems = publishPackProblems({
      root: moduleRoot,
      manifest: moduleManifest,
      files: [...files, 'template-a/keep.txt'],
    });
    expect(moduleProblems.join('；')).toContain('不应发布的文件');
    expect(moduleProblems.join('；')).not.toContain('模板目录');
  });
});
