import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OPENCLI_CATALOG_ENV, OPENCLI_NPM_PACKAGE } from '@dsh-workbench/shared/host';
import {
  opencliCatalogOf,
  opencliCatalogPathOf,
  opencliInstalledSitesOf,
  opencliRuntimePathsOf,
  opencliSiteCommandsOf,
} from '../opencli-command-face.js';

const temps: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-opencli-face-'));
  temps.push(dir);
  return dir;
}

function clisDirOf(root: string): string {
  return join(root, 'home', '.opencli', 'clis');
}

function makeSite(
  root: string,
  entry: string,
  options: {
    readonly manifest?: unknown;
    readonly packageJson?: unknown;
    readonly commands?: readonly string[];
    readonly files?: readonly string[];
  },
): string {
  const dir = join(clisDirOf(root), entry);
  mkdirSync(dir, { recursive: true });
  if (options.manifest !== undefined) {
    writeFileSync(join(dir, 'opencli-plugin.json'), JSON.stringify(options.manifest), 'utf8');
  }
  if (options.packageJson !== undefined) {
    writeFileSync(join(dir, 'package.json'), JSON.stringify(options.packageJson), 'utf8');
  }
  for (const command of options.commands ?? []) {
    writeFileSync(join(dir, `${command}.js`), '', 'utf8');
  }
  for (const file of options.files ?? []) {
    writeFileSync(join(dir, file), '', 'utf8');
  }
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('opencliRuntimePathsOf', () => {
  it('指定 root 时落点全从它推出来，catalog 在工具链包里', () => {
    const root = join(tempDir(), 'opencli');
    const paths = opencliRuntimePathsOf({ root });
    const toolchainDir = join(root, 'toolchain', 'node_modules', ...OPENCLI_NPM_PACKAGE.split('/'));
    expect(paths).toEqual({
      root,
      home: join(root, 'home'),
      toolchainDir,
      catalogPath: join(toolchainDir, 'cli-manifest.json'),
      sitesDir: join(root, 'home', '.opencli', 'clis'),
    });
  });

  it('默认落点走 runtimeLayoutOf(opencli)', () => {
    const workbench = join(tempDir(), 'wb');
    vi.stubEnv('DSH_WORKBENCH_HOME', workbench);
    const paths = opencliRuntimePathsOf();
    const root = join(workbench, 'opencli');
    expect(paths.root).toBe(root);
    expect(paths.home).toBe(join(root, 'home'));
    expect(paths.sitesDir).toBe(join(root, 'home', '.opencli', 'clis'));
    expect(paths.catalogPath).toBe(
      join(root, 'toolchain', 'node_modules', ...OPENCLI_NPM_PACKAGE.split('/'), 'cli-manifest.json'),
    );
  });

  it('★★ catalog 路径被 OPENCLI_CATALOG_ENV 覆盖（去空白；空串仍走默认）', () => {
    const root = join(tempDir(), 'opencli');
    const custom = join(tempDir(), 'custom-manifest.json');
    expect(
      opencliRuntimePathsOf({ root, env: { [OPENCLI_CATALOG_ENV]: `  ${custom}  ` } }).catalogPath,
    ).toBe(custom);
    expect(
      opencliRuntimePathsOf({ root, env: { [OPENCLI_CATALOG_ENV]: '   ' } }).catalogPath,
    ).toBe(join(root, 'toolchain', 'node_modules', ...OPENCLI_NPM_PACKAGE.split('/'), 'cli-manifest.json'));
  });
});

describe('opencliCatalogPathOf', () => {
  it('env 覆盖优先，空串退回隔离工具链里的清单', () => {
    const workbench = join(tempDir(), 'wb');
    vi.stubEnv('DSH_WORKBENCH_HOME', workbench);
    const fallback = join(
      workbench,
      'opencli',
      'toolchain',
      'node_modules',
      ...OPENCLI_NPM_PACKAGE.split('/'),
      'cli-manifest.json',
    );
    expect(opencliCatalogPathOf()).toBe(fallback);
    expect(opencliCatalogPathOf({ [OPENCLI_CATALOG_ENV]: '' })).toBe(fallback);
    expect(opencliCatalogPathOf({ [OPENCLI_CATALOG_ENV]: ' /tmp/other.json ' })).toBe('/tmp/other.json');
  });
});

describe('opencliCatalogOf', () => {
  it('按 site 收集命令并展开 aliases，忽略不完整条目', () => {
    const dir = tempDir();
    const file = join(dir, 'cli-manifest.json');
    writeFileSync(
      file,
      JSON.stringify([
        { site: 'zhihu', name: 'hot', aliases: ['h', ''] },
        { site: 'zhihu', name: 'search', aliases: [3] },
        { site: 'weibo', name: 'feed' },
        { site: '', name: 'bad' },
        { site: 'zhihu', name: '' },
        null,
        'text',
      ]),
      'utf8',
    );
    const catalog = opencliCatalogOf(file);
    expect(catalog.commands.get('zhihu')).toEqual(['hot', 'h', 'search']);
    expect(catalog.commands.get('weibo')).toEqual(['feed']);
    expect(catalog.commands.size).toBe(2);
  });

  it('合法空数组是一个可用清单', () => {
    const dir = tempDir();
    const file = join(dir, 'cli-manifest.json');
    writeFileSync(file, '[]', 'utf8');
    const catalog = opencliCatalogOf(file);
    expect(catalog.commands.size).toBe(0);
  });

  it('文件不在 / 不是数组 → 空清单', () => {
    const dir = tempDir();
    expect(opencliCatalogOf(join(dir, 'absent.json')).commands.size).toBe(0);
    const objectFile = join(dir, 'object.json');
    writeFileSync(objectFile, '{"site":"zhihu"}', 'utf8');
    expect(opencliCatalogOf(objectFile).commands.size).toBe(0);
  });

  it('坏文件 → 空清单', () => {
    const dir = tempDir();
    const file = join(dir, 'cli-manifest.json');
    writeFileSync(file, '{ 坏掉的', 'utf8');
    const catalog = opencliCatalogOf(file);
    expect(catalog.commands.size).toBe(0);
  });
});

describe('opencliSiteCommandsOf', () => {
  it('只算 .js，排除 .d.js / .test.js / index / _ 前缀，按名排序', () => {
    const dir = tempDir();
    for (const file of [
      'b.js',
      'a.js',
      'index.js',
      '_private.js',
      'types.d.js',
      'a.test.js',
      'readme.txt',
    ]) {
      writeFileSync(join(dir, file), '', 'utf8');
    }
    expect(opencliSiteCommandsOf(dir)).toEqual(['a', 'b']);
  });

  it('目录不在 → 空列表', () => {
    expect(opencliSiteCommandsOf(join(tempDir(), 'absent'))).toEqual([]);
  });
});

describe('opencliInstalledSitesOf', () => {
  it('列出用户 site：manifest name / version、package.json 版本回退、命令过滤、目录回退与排序', () => {
    const root = join(tempDir(), 'opencli');
    const zetaDir = makeSite(root, 'zeta', {
      manifest: { name: 'zeta', version: '1.0.0' },
      commands: ['build', 'index', '_hidden', 'types.d', 'gone.test', 'alpha'],
    });
    const fallbackDir = makeSite(root, 'alpha-dir', {
      manifest: { version: ' ' },
      packageJson: { version: '2.0.0' },
      commands: ['run'],
    });
    makeSite(root, '.hidden', { manifest: { name: 'hidden' }, commands: ['run'] });
    writeFileSync(join(clisDirOf(root), 'not-a-dir.txt'), '', 'utf8');
    const sites = opencliInstalledSitesOf({ root });
    expect(sites).toEqual([
      { name: 'alpha-dir', version: '2.0.0', dir: fallbackDir, commands: ['run'] },
      { name: 'zeta', version: '1.0.0', dir: zetaDir, commands: ['alpha', 'build'] },
    ]);
  });

  it('manifest 的 name 优先于目录名；没有任何版本事实时版本为空串', () => {
    const root = join(tempDir(), 'opencli');
    const dir = makeSite(root, 'dir-name', {
      manifest: { name: 'site-name', version: '3.1.0' },
      commands: ['one'],
    });
    const bare = makeSite(root, 'bare', {});
    expect(opencliInstalledSitesOf({ root })).toEqual([
      { name: 'bare', version: '', dir: bare, commands: [] },
      { name: 'site-name', version: '3.1.0', dir, commands: ['one'] },
    ]);
  });

  it('没有 clis 目录 → 空列表', () => {
    expect(opencliInstalledSitesOf({ root: join(tempDir(), 'opencli') })).toEqual([]);
  });
});
