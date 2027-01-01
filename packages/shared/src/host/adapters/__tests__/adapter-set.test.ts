import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DshHostContext } from '../../../api/dsh.js';
import { overlayAdapterSet, loadAdapterSet, resolveAdapterSet, validateAdapterSet } from '../adapter-set.js';
import { fakeAdapterSet } from '../../../testing/fake-adapter-set.js';

const dirs: string[] = [];

function profileOf(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-adapter-set-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture-profile', private: true, type: 'module' }));
  return dir;
}

function install(dir: string, name: string, source: string): void {
  const pkg = join(dir, 'node_modules', name);
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', type: 'module', exports: { '.': './index.js' } }),
  );
  writeFileSync(join(pkg, 'index.js'), source);
}

function installEsmOnly(dir: string, name: string, source: string): void {
  const pkg = join(dir, 'node_modules', name);
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', type: 'module', exports: { '.': { import: './index.js' } } }),
  );
  writeFileSync(join(pkg, 'index.js'), source);
}

function installDual(dir: string, name: string, esmSource: string, cjsSource: string): void {
  const pkg = join(dir, 'node_modules', name);
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    join(pkg, 'package.json'),
    JSON.stringify({
      name,
      version: '1.0.0',
      exports: { '.': { import: './index.mjs', require: './index.cjs' } },
    }),
  );
  writeFileSync(join(pkg, 'index.mjs'), esmSource);
  writeFileSync(join(pkg, 'index.cjs'), cjsSource);
}

function ctxOf(dir: string | null): DshHostContext {
  return {
    get: (key: string) => (key === 'profileContext' && dir !== null ? { dir } : undefined),
  } as unknown as DshHostContext;
}

const FULL = `{
  apiVersion: 2,
  id: 'fixture',
  version: '1.0.0',
  data: {
    read: async () => ({ ok: true, data: {} }),
    request: async () => ({ ok: true, data: {} }),
    requestMany: async () => ({}),
    submit: async () => ({ ok: true, data: {} }),
    plan: async () => ({}),
    submitPlan: async () => ({}),
  },
  supply: {
    env: {
      resolvePluginSource: () => ({ ok: false, problem: 'not-declared' }),
      libInstallCommand: () => '',
      libUninstallCommand: () => '',
      pluginInstallPlan: () => ({ ok: false, problem: 'not-declared' }),
      recoveryCommand: () => '',
      latestVersion: async () => undefined,
      missingReleaseParts: async () => ({ packages: [], missing: [], unconfirmed: [] }),
      probeRelease: async () => undefined,
      versionManifestOf: async () => undefined,
      splitNpmSpec: () => undefined,
    },
    modules: {
      isolatedRoot: () => '/tmp',
      isolatedHome: () => '/tmp/home',
      beforeLibInstall: () => {},
      afterLibInstall: () => {},
      profileDirOf: () => null,
      installedRoster: () => ({}),
      readBundleManager: () => undefined,
      createRegistryNotebook: () => ({}),
      registryDeclarationOf: async () => undefined,
      pathDeclarationOf: () => undefined,
      declarationRefusalOf: () => [],
      refusalReason: () => '',
      packageRouteOf: async () => undefined,
      isNewerVersion: () => false,
      startSelfUpdate: () => ({}),
    },
  },
  runtime: {
    packageRoot: () => '/tmp',
    capabilities: () => ({ console: false, pluginMarket: false, browserBridge: false }),
    commands: () => ({}),
    runners: () => ({}),
    health: () => ({}),
    seed: () => undefined,
  },
}`;

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('loadAdapterSet：从 profile 解析 set，失败不抛', () => {
  it('没配置 → not-configured（不是错误）', async () => {
    const loaded = await loadAdapterSet(ctxOf(profileOf()), undefined);
    expect(loaded).toMatchObject({ ok: false, failure: 'not-configured' });
  });

  it('不是包名 → malformed', async () => {
    const loaded = await loadAdapterSet(ctxOf(profileOf()), './local-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'malformed' });
  });

  it('没有 profile → no-profile', async () => {
    const loaded = await loadAdapterSet(ctxOf(null), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'no-profile' });
  });

  it('没有 profile 时先报 no-profile，不先纠结包名', async () => {
    const loaded = await loadAdapterSet(ctxOf(null), './local-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'no-profile' });
  });

  it('profile 里没装 → not-resolvable', async () => {
    const loaded = await loadAdapterSet(ctxOf(profileOf()), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'not-resolvable' });
  });

  it('只导出 import 条件的 ESM 包也能从 profile 解析', async () => {
    const dir = profileOf();
    installEsmOnly(dir, 'esm-set', `export function createAdapterSet() { return ${FULL}; }`);
    const loaded = await loadAdapterSet(ctxOf(dir), 'esm-set');
    expect(loaded.ok).toBe(true);
  });

  it('双条件包走 import 那一份入口，不是 require 的 CJS 面', async () => {
    const dir = profileOf();
    installDual(
      dir,
      'dual-set',
      `export function createAdapterSet() { return ${FULL}; }`,
      'module.exports = { notTheFactory: 1 };',
    );
    const loaded = await loadAdapterSet(ctxOf(dir), 'dual-set');
    expect(loaded.ok).toBe(true);
  });

  it('正常 set → ok，返回 core 成员', async () => {
    const dir = profileOf();
    install(dir, 'fixture-set', `export function createAdapterSet() { return ${FULL}; }`);
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.spec).toBe('fixture-set');
      expect(loaded.set.data).toBeDefined();
      expect(loaded.set.supply).toBeDefined();
    }
  });

  it('没有工厂 → bad-export', async () => {
    const dir = profileOf();
    install(dir, 'fixture-set', 'export const nope = 1;');
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'bad-export' });
  });

  it('工厂抛错 → factory-failed', async () => {
    const dir = profileOf();
    install(dir, 'fixture-set', 'export function createAdapterSet() { throw new Error("boom"); }');
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'factory-failed' });
  });

  it('协议版本不对 → incompatible-version', async () => {
    const dir = profileOf();
    install(dir, 'fixture-set', `export function createAdapterSet() { return { ...${FULL}, apiVersion: 1 }; }`);
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'incompatible-version' });
  });

  it('没有覆盖任何成员 → missing-member', async () => {
    const dir = profileOf();
    install(
      dir,
      'fixture-set',
      'export function createAdapterSet() { return { apiVersion: 2, id: "fixture", version: "1.0.0" }; }',
    );
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    if (!loaded.ok) expect(loaded.detail).toContain('没有覆盖任何');
  });

  it('只覆写一个成员也能加载，未提供的成员留给默认集合', async () => {
    const dir = profileOf();
    install(
      dir,
      'runtime-only-set',
      'export function createAdapterSet() { return { apiVersion: 2, id: "runtime-only", version: "1.0.0", runtime: { packageRoot: () => "/tmp", capabilities: () => ({ console: false, pluginMarket: false, browserBridge: false }), commands: () => ({}), runners: () => ({}), health: () => ({}), seed: () => undefined } }; }',
    );
    const resolved = await resolveAdapterSet(ctxOf(dir), 'runtime-only-set', async () => fakeAdapterSet());
    expect(resolved.load.ok).toBe(true);
    expect(resolved.usedDefaults).toBe(true);
    expect(resolved.set.runtime.packageRoot('/x')).toBe('/tmp');
    expect(resolved.defaulted).not.toContain('runtime');
    expect(resolved.defaulted).toContain('data');
  });

  it('合并保留 libs / browserBridge 默认值', () => {
    const defaults = fakeAdapterSet({
      libs: { load: async <T = unknown>(): Promise<T> => ({}) as T },
      browserBridge: {
        tools: () => [],
        run: async () => ({ ok: true, stdout: '', stderr: '', exitCode: 0, timedOut: false, truncated: false }),
      },
    });
    const loaded = validateAdapterSet({ apiVersion: 3, id: 'only-data', version: '1.0.0', data: fakeAdapterSet().data }, 'only-data');
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const merged = overlayAdapterSet(defaults, loaded.set);
    expect(merged.libs).toBe(defaults.libs);
    expect(merged.browserBridge).toBe(defaults.browserBridge);
    expect(merged.runtime).toBe(defaults.runtime);
    expect(merged.data).toBe(loaded.set.data);
  });

  it('覆写集合的成员来源可区分：完整集合没有默认成员', async () => {
    const dir = profileOf();
    install(dir, 'full-set-2', `export function createAdapterSet() { return ${FULL}; }`);
    const resolved = await resolveAdapterSet(ctxOf(dir), 'full-set-2', async () => {
      throw new Error('完整 set 不该建默认');
    });
    expect(resolved.usedDefaults).toBe(false);
    expect(resolved.defaulted).toEqual([]);
  });

  it('缺 id / version → missing-member，点名', async () => {
    const dir = profileOf();
    install(
      dir,
      'fixture-set',
      'export function createAdapterSet() { return { apiVersion: 2, data: { read: async () => ({ ok: true, data: {} }) }, supply: { resolvePluginSource: () => ({ ok: false, problem: "not-declared" }) }, profile: { dirOf: () => null }, probe: { probeUnits: async () => [] } }; }',
    );
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    if (!loaded.ok) expect(loaded.detail).toContain('id');
  });

  it('旧插件面没有 declaredPluginCommands 仍能过校验：新方法是可选能力', () => {
    const loaded = validateAdapterSet(
      {
        apiVersion: 2,
        id: 'legacy-plugins',
        version: '1.0.0',
        plugins: {
          declarationLookup: () => () => undefined,
          createUnits: () => ({ refresh: async () => ({}), touch: () => {}, report: () => ({}), dispose: () => {} }),
        },
      },
      'legacy-plugins',
    );
    expect(loaded.ok).toBe(true);
  });

  it('supply 少了 libUninstallCommand → missing-member（加载期就点名）', async () => {
    const dir = profileOf();
    const missing = FULL.replace("      libUninstallCommand: () => '',\n", '');
    install(dir, 'missing-uninstall-set', `export function createAdapterSet() { return ${missing}; }`);
    const loaded = await loadAdapterSet(ctxOf(dir), 'missing-uninstall-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    if (!loaded.ok) expect(loaded.detail).toContain('supply.env.libUninstallCommand');
  });

  it('关键方法不是函数 → missing-member', async () => {
    const dir = profileOf();
    install(
      dir,
      'fixture-set',
      'export function createAdapterSet() { return { apiVersion: 2, id: "fixture", version: "1.0.0", data: {}, supply: { resolvePluginSource: () => ({ ok: false, problem: "not-declared" }) }, profile: { dirOf: () => null }, probe: { probeUnits: async () => [] } }; }',
    );
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    if (!loaded.ok) expect(loaded.detail).toContain('data.read');
  });

  it('完整 set → 不建、不 seed 默认集合', async () => {
    const dir = profileOf();
    install(dir, 'full-set', `export function createAdapterSet() { return ${FULL}; }`);
    const resolved = await resolveAdapterSet(ctxOf(dir), 'full-set', async () => {
      throw new Error('完整 set 不该建默认');
    });
    expect(resolved.load.ok).toBe(true);
    expect(resolved.usedDefaults).toBe(false);
    expect(resolved.defaulted).toEqual([]);
    expect(resolved.set.id).toBe('fixture');
  });

  it('入口加载失败 → import-failed', async () => {
    const dir = profileOf();
    install(dir, 'fixture-set', 'export function createAdapterSet( {');
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'import-failed' });
  });

  it('没实现 data.plan 算缺成员（plan 是必备的）', async () => {
    const dir = profileOf();
    const without = FULL.replace('    plan: async () => ({}),\n', '');
    install(dir, 'fixture-set', `export function createAdapterSet() { return ${without}; }`);
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    expect(loaded.ok ? '' : loaded.detail).toContain('data.plan');
  });

  it('没实现 data.submitPlan 算缺成员（v2 起 submitPlan 必备）', async () => {
    const dir = profileOf();
    const without = FULL.replace('    submitPlan: async () => ({}),\n', '');
    install(dir, 'fixture-set', `export function createAdapterSet() { return ${without}; }`);
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    expect(loaded.ok ? '' : loaded.detail).toContain('data.submitPlan');
  });

  it('v3 集合只要 data.read 与 data.plan，旧四法可省略', () => {
    const loaded = validateAdapterSet(
      {
        apiVersion: 3,
        id: 'v3-minimal',
        version: '1.0.0',
        data: {
          read: async () => ({ ok: true, data: {} }),
          plan: async () => ({}),
        },
      },
      'v3-minimal',
    );
    expect(loaded.ok).toBe(true);
  });

  it('v3 集合缺 data.plan 算缺成员，不再要求 request / submitPlan', () => {
    const loaded = validateAdapterSet(
      {
        apiVersion: 3,
        id: 'v3-no-plan',
        version: '1.0.0',
        data: { read: async () => ({ ok: true, data: {} }) },
      },
      'v3-no-plan',
    );
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    if (!loaded.ok) expect(loaded.detail).toContain('data.plan');
  });

  it('v2 兼容窗仍要求旧六法：少了 data.request 就拒绝', () => {
    const loaded = validateAdapterSet(
      {
        apiVersion: 2,
        id: 'v2-no-request',
        version: '1.0.0',
        data: {
          read: async () => ({ ok: true, data: {} }),
          requestMany: async () => ({}),
          submit: async () => ({ ok: true, data: {} }),
          plan: async () => ({}),
          submitPlan: async () => ({}),
        },
      },
      'v2-no-request',
    );
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
    if (!loaded.ok) expect(loaded.detail).toContain('data.request');
  });

  it('v3 集合带旧四法也兼容：多余方法被忽略', () => {
    const loaded = validateAdapterSet(
      {
        apiVersion: 3,
        id: 'v3-with-legacy-methods',
        version: '1.0.0',
        data: {
          read: async () => ({ ok: true, data: {} }),
          request: async () => ({ ok: true, data: {} }),
          requestMany: async () => ({}),
          submit: async () => ({ ok: true, data: {} }),
          plan: async () => ({}),
          submitPlan: async () => ({}),
        },
      },
      'v3-with-legacy-methods',
    );
    expect(loaded.ok).toBe(true);
  });

  it('data.plan 给了但不是函数，算缺成员', async () => {
    const dir = profileOf();
    const broken = FULL.replace('plan: async () => ({})', 'plan: 1');
    install(dir, 'fixture-set', `export function createAdapterSet() { return ${broken}; }`);
    const loaded = await loadAdapterSet(ctxOf(dir), 'fixture-set');
    expect(loaded).toMatchObject({ ok: false, failure: 'missing-member' });
  });
});
