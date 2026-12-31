import path from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PluginPlanStep } from '@dsh-workbench/shared';
import { planLineOf, planStepText } from '@dsh-workbench/shared/host-internal/platform';
import { resolvePluginSource } from '../plugin-source.js';

const DSH_HOME = '/tmp/dshhome';
const ROOT = path.join(DSH_HOME, 'workbench', 'opencli');
const at = (...parts: string[]): string => path.join(ROOT, ...parts);
const REGISTRY = 'https://npm.example.com/team/repo';
const ENV = 'DSH_WB_TEST_REGISTRY';
const PREFIX = at('plugins-npm');
const PEER_DIR = at('plugins-npm', 'node_modules', '@jackwener', 'opencli');
const PEER_PARENT = at('plugins-npm', 'node_modules', '@jackwener');
const PEER_TARGET = at('toolchain', 'node_modules', '@jackwener', 'opencli');
const SITE = at('home', '.opencli', 'clis', 'demo');

const POSIX_ONLY = ['rm -rf', 'mkdir -p', 'ln -s', 'cp -R', '|| true'];

function runLineOf(step: PluginPlanStep | undefined): string {
  if (step?.kind !== 'run') throw new Error('这一步该是命令步');
  return step.line;
}

const tempRoots: string[] = [];

function tempHome(recordStore: string | undefined): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'wb-plugin-'));
  tempRoots.push(dir);
  if (recordStore !== undefined) {
    const file = path.join(dir, 'workbench', 'opencli', 'plugins-npm', 'node_modules', '.modules.yaml');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `storeDir: ${recordStore}\n`, 'utf8');
  }
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function npm(
  options: { version?: string; mode?: 'install' | 'update'; plugin?: string; command?: string } = {},
) {
  vi.stubEnv('DSH_HOME', DSH_HOME);
  vi.stubEnv(ENV, REGISTRY);
  return resolvePluginSource(
    { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV },
    process.env,
    {
      plugin: options.plugin ?? 'demo',
      ...(options.command === undefined ? {} : { command: options.command }),
      ...(options.version === undefined ? {} : { version: options.version }),
      ...(options.mode === undefined ? {} : { mode: options.mode }),
    },
  );
}

describe('resolvePluginSource：git / local', () => {
  it('git：拉到托管目录并链成站点', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    const resolved = resolvePluginSource({ kind: 'git', url: 'git@x:demo.git' }, {}, { plugin: 'demo' });
    if (!resolved.ok) throw new Error('应该解析得出');
    const managed = at('plugins-git', 'demo');
    expect(resolved.steps).toContainEqual({
      kind: 'run',
      line: "git clone 'git@x:demo.git' '" + managed + "'",
      category: 'install',
    });
    expect(resolved.steps).toContainEqual({ kind: 'link', target: managed, path: SITE, category: 'finish' });
    expect(resolved.steps.some((step) => step.kind === 'run' && /\bplugin (?:install|uninstall|update|list)\b/.test(step.line))).toBe(false);
  });

  it('git：没给站点名时从 git 地址的 path 末段起名', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    for (const url of [
      'git@git.example:team/demo.git',
      'ssh://git@git.example/team/demo.git',
      'git+https://git.example/team/demo.git',
    ]) {
      const resolved = resolvePluginSource({ kind: 'git', url }, {}, {});
      if (!resolved.ok) throw new Error(`应该解析得出：${url}`);
      expect(resolved.steps).toContainEqual({
        kind: 'link',
        target: at('plugins-git', 'demo'),
        path: SITE,
        category: 'finish',
      });
    }
    expect(resolvePluginSource({ kind: 'git', url: 'file:./demo' }, {})).toEqual({ ok: false, problem: 'malformed' });
  });

  it('local：从环境变量读路径并直接链本地插件根目录', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    const resolved = resolvePluginSource(
      { kind: 'local', env: 'X_PLUGIN' },
      { X_PLUGIN: ' /opt/plugin ' },
      { plugin: 'demo' },
    );
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.steps).toEqual([
      { kind: 'link', target: '/opt/plugin', path: SITE, category: 'finish' },
    ]);
    expect(resolved.line).toBe(planLineOf(resolved.steps));
  });

  it('没声明 → not-declared（不许猜地址）', () => {
    expect(resolvePluginSource(undefined, {})).toEqual({ ok: false, problem: 'not-declared' });
  });

  it('★ local 的变量没设 → env-missing，并报出是哪个变量', () => {
    expect(resolvePluginSource({ kind: 'local', env: 'X_PLUGIN' }, {})).toEqual({
      ok: false,
      problem: 'env-missing',
      env: 'X_PLUGIN',
    });
  });

  it('★ 变量设了但是空的 → 同样当没设（空串不是路径）', () => {
    expect(resolvePluginSource({ kind: 'local', env: 'X_PLUGIN' }, { X_PLUGIN: '   ' })).toEqual({
      ok: false,
      problem: 'env-missing',
      env: 'X_PLUGIN',
    });
  });

  it('git 地址是空的 → malformed（等于没声明）', () => {
    expect(resolvePluginSource({ kind: 'git', url: '  ' }, {})).toEqual({ ok: false, problem: 'malformed' });
  });
});

describe('resolvePluginSource：npm（装进工作台自己的隔离运行时，再链成站点）', () => {
  it('★ 首次安装：mkdir → 拆旧 peer → pnpm add → 建 peer 链接 → 链站点', () => {
    const resolved = npm();
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.steps.map((step) => step.kind)).toEqual(['mkdir', 'remove', 'run', 'mkdir', 'link', 'link']);
    expect(resolved.steps[0]).toEqual({ kind: 'mkdir', path: PREFIX, category: 'prepare' });
    expect(resolved.steps[1]).toEqual({ kind: 'remove', path: PEER_DIR, category: 'prepare' });
    const line = runLineOf(resolved.steps[2]);
    expect(line).toContain('pnpm add');
    expect(line).toContain(`--dir '${PREFIX}'`);
    expect(line).toContain("'opencli-plugin-demo@latest'");
    expect(line).toContain(`--registry '${REGISTRY}'`);
    expect(line).not.toContain(' -g');
    expect(line).not.toContain('--store-dir');
    expect(line).toContain("--allow-build='opencli-plugin-demo'");
    expect(resolved.steps[3]).toEqual({ kind: 'mkdir', path: PEER_PARENT, category: 'wire' });
    expect(resolved.steps[4]).toEqual({ kind: 'link', target: PEER_TARGET, path: PEER_DIR, category: 'wire' });
    expect(resolved.steps[5]).toEqual({
      kind: 'link',
      target: at('plugins-npm', 'node_modules', 'opencli-plugin-demo'),
      path: SITE,
      category: 'finish',
    });
  });

  it('★ 干净机器：pnpm add --dir 之前必须先建 prefix 目录', () => {
    const resolved = npm();
    if (!resolved.ok) throw new Error('应该解析得出');
    const firstRun = resolved.steps.findIndex((step) => step.kind === 'run');
    const firstMkdir = resolved.steps.findIndex((step) => step.kind === 'mkdir' && step.path === PREFIX);
    expect(firstMkdir).toBeGreaterThanOrEqual(0);
    expect(firstMkdir).toBeLessThan(firstRun);
    expect(resolved.line).not.toContain('--store-dir');
  });

  it('★ peer 链接必须「先删再链」', () => {
    const resolved = npm();
    if (!resolved.ok) throw new Error('应该解析得出');
    const removeAt = resolved.steps.findIndex((step) => step.kind === 'remove' && step.path === PEER_DIR);
    const linkAt = resolved.steps.findIndex((step) => step.kind === 'link' && step.path === PEER_DIR);
    expect(removeAt).toBeGreaterThanOrEqual(0);
    expect(linkAt).toBeGreaterThan(removeAt);
  });

  it('★ 注册表写进 --registry，不拼 NAME= 前缀', () => {
    const resolved = npm();
    if (!resolved.ok) throw new Error('应该解析得出');
    const line = runLineOf(resolved.steps.find((step) => step.kind === 'run'));
    expect(line).toContain(`--registry '${REGISTRY}'`);
    expect(resolved.line).not.toMatch(/(?<!\$env:)NPM_CONFIG_REGISTRY=/);
  });

  it('★ win32 下每一步都渲染得出来，且没有 POSIX-only 编排', () => {
    const resolved = npm();
    if (!resolved.ok) throw new Error('应该解析得出');
    for (const step of resolved.steps) {
      const text = planStepText(step, 'win32');
      for (const token of POSIX_ONLY) expect(text, `${step.kind}: ${text}`).not.toContain(token);
    }
    const line = planLineOf(resolved.steps, 'win32');
    for (const token of POSIX_ONLY) expect(line).not.toContain(token);
  });

  it('★ 人可照做的一行 = 把步骤按顺序连起来', () => {
    const resolved = npm();
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.line).toBe(planLineOf(resolved.steps));
    expect(resolved.line).not.toContain('|| true');
    expect(resolved.line).not.toContain('plugin ');
  });

  it('版本号可以是具体的（升级时传源上那一版）', () => {
    const resolved = npm({ version: '1.2.3', mode: 'update' });
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.line).toContain("'opencli-plugin-demo@1.2.3'");
    expect(resolved.steps.some((step) => step.kind === 'run' && step.line.includes("plugin "))).toBe(false);
  });

  it('变量没设、清单也没给缺省地址 → env-missing，并报出是哪个变量', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    vi.stubEnv(ENV, '');
    const resolved = resolvePluginSource(
      { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV },
      {},
      { plugin: 'demo' },
    );
    expect(resolved).toEqual({ ok: false, problem: 'env-missing', env: ENV });
  });

  it('★ 变量没设、清单给了缺省地址 → 用它', () => {
    const resolved = resolvePluginSource(
      { kind: 'npm', package: 'opencli-plugin-demo', registryDefault: 'https://fallback.example' },
      {},
      { plugin: 'demo' },
    );
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.line).toContain("--registry 'https://fallback.example'");
  });

  it('★ 环境变量设了 → 它压过缺省地址', () => {
    const resolved = resolvePluginSource(
      { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV, registryDefault: 'https://fallback.example' },
      { [ENV]: REGISTRY },
      { plugin: 'demo' },
    );
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.line).toContain(`--registry '${REGISTRY}'`);
    expect(resolved.line).not.toContain('fallback.example');
  });

  it('包名是空的 → malformed（等于没声明）', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    expect(
      resolvePluginSource({ kind: 'npm', package: '  ', registryEnv: ENV }, { [ENV]: REGISTRY }, {}),
    ).toEqual({ ok: false, problem: 'malformed' });
  });

  it('★ 显式 env 里的 pnpm 压过进程环境', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    vi.stubEnv('DSH_WB_PNPM', '/wrong/pnpm');
    const resolved = resolvePluginSource(
      { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV },
      { [ENV]: REGISTRY, DSH_WB_PNPM: '/right/pnpm' },
      { plugin: 'demo' },
    );
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(runLineOf(resolved.steps.find((step) => step.kind === 'run'))).toContain('/right/pnpm add');
  });

  it('★ 显式 platform 决定安装计划那一行怎么写', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    const resolved = resolvePluginSource(
      { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV },
      { [ENV]: REGISTRY },
      { plugin: 'demo', platform: 'win32' },
    );
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.line).toContain('New-Item -ItemType Junction');
    expect(resolved.line).not.toContain('ln -s');
  });
});

describe('resolvePluginSource：pnpm 的 store 不再手写', () => {
  it('★ 既有 plugins-npm/node_modules 记着别的 store 也不再照抄', () => {
    const home = tempHome(path.join('/tmp/other-home', 'npm-cache'));
    vi.stubEnv('DSH_HOME', home);
    vi.stubEnv(ENV, REGISTRY);
    const resolved = resolvePluginSource(
      { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV },
      process.env,
      { plugin: 'demo' },
    );
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.line).not.toContain('--store-dir');
  });
});

describe('resolvePluginSource：卸载、更新与无来源', () => {
  it('remove 只删站点链接；给了包名再删隔离前缀里的包', () => {
    const home = tempHome(undefined);
    vi.stubEnv('DSH_HOME', home);
    const site = path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo');
    const onlyLink = resolvePluginSource(undefined, {}, { plugin: 'demo', mode: 'remove' });
    if (!onlyLink.ok) throw new Error('应该解析得出');
    expect(onlyLink.steps).toEqual([{ kind: 'remove', path: site, category: 'finish' }]);
    const withPackage = resolvePluginSource(undefined, {}, {
      plugin: 'demo',
      package: 'opencli-plugin-demo',
      mode: 'remove',
    });
    if (!withPackage.ok) throw new Error('应该解析得出');
    expect(withPackage.steps).toEqual([
      { kind: 'remove', path: site, category: 'finish' },
      {
        kind: 'remove',
        path: path.join(home, 'workbench', 'opencli', 'plugins-npm', 'node_modules', 'opencli-plugin-demo'),
        category: 'finish',
      },
    ]);
    expect(onlyLink.line).not.toMatch(/\bplugin (?:install|uninstall|update)\b/);
  });

  it('remove 覆盖声明的全部来源，不按第一个来源猜', () => {
    const home = tempHome(undefined);
    vi.stubEnv('DSH_HOME', home);
    const resolved = resolvePluginSource(undefined, {}, {
      plugin: 'demo',
      mode: 'remove',
      sources: [
        { kind: 'npm', package: 'opencli-plugin-demo' },
        { kind: 'git', url: 'git@x:demo.git' },
        { kind: 'local', path: '/opt/local-plugin' },
      ],
    });
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.steps).toEqual([
      {
        kind: 'remove',
        path: path.join(home, 'workbench', 'opencli', 'home', '.opencli', 'clis', 'demo'),
        category: 'finish',
      },
      {
        kind: 'remove',
        path: path.join(home, 'workbench', 'opencli', 'plugins-npm', 'node_modules', 'opencli-plugin-demo'),
        category: 'finish',
      },
      {
        kind: 'remove',
        path: path.join(home, 'workbench', 'opencli', 'plugins-git', 'demo'),
        category: 'finish',
      },
    ]);
  });

  it('update 无来源不再拼 plugin update；有 npm 来源会重装并重链', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    vi.stubEnv(ENV, REGISTRY);
    expect(resolvePluginSource(undefined, {}, { plugin: 'demo', mode: 'update' })).toEqual({
      ok: false,
      problem: 'not-declared',
    });
    const resolved = resolvePluginSource(
      { kind: 'npm', package: 'opencli-plugin-demo', registryEnv: ENV },
      process.env,
      { plugin: 'demo', version: '1.2.3', mode: 'update' },
    );
    if (!resolved.ok) throw new Error('应该解析得出');
    expect(resolved.steps.some((step) => step.kind === 'run' && step.line.includes(' plugin '))).toBe(false);
    expect(resolved.steps).toContainEqual({
      kind: 'link',
      target: path.join(ROOT, 'plugins-npm', 'node_modules', 'opencli-plugin-demo'),
      path: SITE,
      category: 'finish',
    });
  });

  it('没给插件名 → malformed（不许猜名字）', () => {
    expect(resolvePluginSource(undefined, {}, { mode: 'remove' })).toEqual({ ok: false, problem: 'malformed' });
    expect(resolvePluginSource(undefined, {}, { mode: 'update' })).toEqual({ ok: false, problem: 'not-declared' });
  });

  it('★ 所有来源与模式：生成的计划都不出现 plugin 子命令', () => {
    vi.stubEnv('DSH_HOME', DSH_HOME);
    vi.stubEnv(ENV, REGISTRY);
    vi.stubEnv('DSH_WB_TEST_LOCAL', '/opt/local-plugin');
    const sources = [
      { kind: 'npm' as const, package: 'opencli-plugin-demo', registryEnv: ENV },
      { kind: 'git' as const, url: 'git@x:demo.git', ref: 'v1' },
      { kind: 'local' as const, env: 'DSH_WB_TEST_LOCAL' },
    ];
    for (const source of sources) {
      for (const mode of ['install', 'update', 'remove'] as const) {
        const resolved = resolvePluginSource(source, process.env, {
          plugin: 'demo',
          ...(mode === 'install' ? {} : { mode }),
        });
        if (!resolved.ok) throw new Error(`${source.kind}/${mode} 应该解析得出`);
        for (const step of resolved.steps) {
          if (step.kind !== 'run') continue;
          expect(step.line).not.toMatch(/\bplugin (?:install|uninstall|update|list)\b/);
        }
      }
    }
  });
});
