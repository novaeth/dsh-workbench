import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import { RELEASE_PACKAGES } from '@dsh-workbench/shared/host-internal/supply';
import { SELF_UPDATE_STATES } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { moduleVersionsHandler as moduleVersionsHandlerOf, resetHoldLog } from '../release/bundle-routes';
import { fakeSeamOf } from './seam-fake';

const moduleVersionsHandler = (
  ...args: [
    Parameters<typeof moduleVersionsHandlerOf>[0],
    Parameters<typeof moduleVersionsHandlerOf>[1],
    Parameters<typeof moduleVersionsHandlerOf>[3]?,
    Parameters<typeof moduleVersionsHandlerOf>[4]?,
    Parameters<typeof moduleVersionsHandlerOf>[2]?,
    Parameters<typeof moduleVersionsHandlerOf>[5]?,
    Parameters<typeof moduleVersionsHandlerOf>[6]?,
  ]
) =>
  moduleVersionsHandlerOf(
    args[0],
    args[1],
    args[4] ?? (() => []),
    args[2],
    args[3],
    args[5],
    args[6],
  );

beforeEach(() => {
  resetHoldLog();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function runtimeAnchor(dir: string, version: string): string {
  const at = path.join(dir, 'dsh-runtime', 'package.json');
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, JSON.stringify({ name: '@deepseek-ai/dsh', version }), 'utf8');
  return at;
}

function fakeContext(
  manager: unknown,
  dir?: string,
  logger?: { warn?(message: string): void },
  installAnchor?: string,
): DshHostContext {
  const known: Record<string, unknown> = { pluginManager: manager };
  if (dir !== undefined) {
    known.profileContext = { dir, ...(installAnchor === undefined ? {} : { installAnchor }) };
  }
  return {
    get: (name: string) => known[name],
    ...(logger === undefined ? {} : { logger }),
  } as unknown as DshHostContext;
}

type Source = Readonly<Record<string, readonly string[]>>;

const WORKBENCH_DEPS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '@dsh-workbench/core': {
    '@dsh-workbench/adapters-default': '0.1.19',
    '@dsh-workbench/shared': '0.1.19',
  },
  '@dsh-workbench/adapters-default': {
    '@dsh-workbench/adapter-probe': '0.1.19',
    '@dsh-workbench/adapter-runtime': '0.1.19',
    '@dsh-workbench/adapter-supply': '0.1.19',
    '@dsh-workbench/shared': '0.1.19',
  },
  '@dsh-workbench/adapter-probe': {
    '@dsh-workbench/adapter-runtime': '0.1.19',
    '@dsh-workbench/adapter-supply': '0.1.19',
    '@dsh-workbench/shared': '0.1.19',
  },
  '@dsh-workbench/adapter-runtime': { '@dsh-workbench/shared': '0.1.19' },
  '@dsh-workbench/adapter-supply': {
    '@dsh-workbench/adapter-runtime': '0.1.19',
    '@dsh-workbench/shared': '0.1.19',
  },
  '@dsh-workbench/shared': {},
};

const versionViews = (lines: readonly string[]) =>
  lines.filter(
    (line) =>
      line.includes('npm view') &&
      !line.includes('dist.tarball') &&
      !line.includes('dependencies optionalDependencies'),
  );

function shellWith(
  source: Source,
  manifests: Readonly<Record<string, unknown>> = {},
): { seam: Seam; commands: () => string[] } {
  const fake = createFakeShell((call) => {
    const spec = (/npm view (\S+)/.exec(call.command)?.[1] ?? '').replace(/^'|'$/g, '');
    const cut = spec.lastIndexOf('@');
    const name = cut <= 0 ? spec : spec.slice(0, cut);
    const asked = cut <= 0 ? '' : spec.slice(cut + 1);
    if (call.command.includes('engines')) {
      const manifest = manifests[`${name}@${asked}`];
      return manifest === undefined ? { exitCode: 1, stdout: '' } : { stdout: `${JSON.stringify(manifest)}\n` };
    }
    const known = source[name] ?? [];
    const hit = asked === '' ? known.at(-1) : known.includes(asked) ? asked : undefined;
    if (hit === undefined) return { exitCode: 1, stdout: '', stderr: 'npm error code E404' };
    if (call.command.includes('dependencies optionalDependencies')) {
      const deps = WORKBENCH_DEPS[name] ?? {};
      return { stdout: Object.keys(deps).length === 0 ? '' : JSON.stringify(deps) };
    }
    if (call.command.includes('dist.tarball')) {
      return { stdout: `https://registry.invalid/${name.replace('/', '-')}-${hit}.tgz\n` };
    }
    return { stdout: `${hit}\n` };
  });
  return { seam: fakeSeamOf(fake.shell), commands: fake.commands };
}

const MANAGER = {
  installBundle: async () => ({ application: 'applied', stage: 'install', changed: true, target: 'x' }),
  removeBundle: async () => ({ application: 'applied', stage: 'remove', changed: true, target: 'x' }),
};

describe('工作台自己那份的新版（与模块同一条探针里一起回）', () => {
  const CORE = PLUGIN_ID;
  const SHARED = '@dsh-workbench/shared';
  const TOOLS = '@dsh-workbench/module-tools';
  const SIBLINGS = RELEASE_PACKAGES.filter((name) => name !== CORE);
  const CLOSURE = [
    CORE,
    '@dsh-workbench/adapters-default',
    '@dsh-workbench/adapter-probe',
    '@dsh-workbench/adapter-runtime',
    '@dsh-workbench/adapter-supply',
    SHARED,
  ];

  const released = (version: string): Source =>
    Object.fromEntries(RELEASE_PACKAGES.map((name) => [name, [version]]));

  function coreProfile(options: {
    version?: string;
    spec?: string;
    manifest?: Record<string, unknown>;
  }): { dir: string; cleanup: () => void } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-self-'));
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'dsh-profile-workbench',
        dsh: { profile: { bundles: [CORE] } },
        dependencies: { [CORE]: options.spec ?? '^0.1.18' },
      }),
      'utf8',
    );
    const at = path.join(dir, 'node_modules', CORE);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(
      path.join(at, 'package.json'),
      JSON.stringify({
        name: CORE,
        version: options.version ?? '0.1.18',
        publishConfig: { registry: 'https://self.example/' },
        ...options.manifest,
      }),
      'utf8',
    );
    return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
  }

  function declaredProfile(manifest: Record<string, unknown>): { dir: string; cleanup: () => void } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-self-declared-'));
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'dsh-profile-workbench', ...manifest }),
      'utf8',
    );
    return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
  }

  it('★ 同批平台包都铺开了 → 同一条回包里带上它（界面据此给「更新」，不需要第二次往返）', async () => {
    const { dir, cleanup } = coreProfile({});
    const { seam, commands } = shellWith(released('0.1.19'));

    const result = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { modules: unknown[]; workbench?: Record<string, unknown> };

    const views = versionViews(commands());
    const tarballs = commands().filter((line) => line.includes('dist.tarball'));
    expect(views).toHaveLength(1);
    expect(tarballs).toHaveLength(CLOSURE.length + 1);
    expect([...views, ...tarballs].every((line) => line.includes('https://self.example/'))).toBe(true);
    expect(result.modules).toEqual([]);
    expect(result.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      latest: '0.1.19',
      latestBlocked: { kind: 'unverified' },
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    cleanup();
  });

  it('★ scope=workbench 只问工作台自己的新版本，已装模块一条都不探', async () => {
    const { dir, cleanup } = coreProfile({});
    const file = path.join(dir, 'package.json');
    const profile = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      dsh: { profile: { bundles: string[] } };
      dependencies: Record<string, string>;
    };
    profile.dsh.profile.bundles.push('@a/mod');
    profile.dependencies['@a/mod'] = '^0.1.2';
    fs.writeFileSync(file, JSON.stringify(profile), 'utf8');
    const modDir = path.join(dir, 'node_modules', '@a', 'mod');
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(
      path.join(modDir, 'package.json'),
      JSON.stringify({
        name: '@a/mod',
        version: '0.1.2',
        dsh: { workbench: { unit: 'mod', card: { order: 10 }, tools: [], host: { inject: [] } } },
      }),
      'utf8',
    );
    const { seam, commands } = shellWith({ ...released('0.1.19'), '@a/mod': ['0.2.0'] });

    const result = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams({ scope: 'workbench' }),
    )) as { modules: unknown[]; workbench?: Record<string, unknown> };

    expect(result.modules).toEqual([]);
    expect(result.workbench).toMatchObject({ pkg: CORE, installed: '0.1.18', latest: '0.1.19' });
    expect(commands().some((line) => line.includes('@a/mod'))).toBe(false);
    cleanup();
  });

  it('★ 版本表拒答（link 装法）时自己问这一版的 engines：不兼容就拦住，不用等更新失败', async () => {
    const { dir, cleanup } = coreProfile({});
    const { seam } = shellWith(released('0.1.19'), {
      [`${CORE}@0.1.19`]: { name: CORE, version: '0.1.19', engines: { dsh: '>=0.2.3-alpha.2' } },
    });

    const result = (await moduleVersionsHandler(
      fakeContext({ ...MANAGER }, dir, undefined, runtimeAnchor(dir, '0.2.2-rc.5')),
      seam,
    )(new URLSearchParams())) as { workbench?: Record<string, unknown> };

    expect(result.workbench).toMatchObject({
      pkg: CORE,
      installed: '0.1.18',
      latest: '0.1.19',
      latestBlocked: {
        kind: 'incompatible',
        requirements: { 'engines.dsh': '>=0.2.3-alpha.2' },
        runtimeVersion: '0.2.2-rc.5',
      },
    });
    cleanup();
  });

  it('★ 自己问出来兼容 → 不带 latestBlocked（不再一律「未验证」）', async () => {
    const { dir, cleanup } = coreProfile({});
    const { seam } = shellWith(released('0.1.19'), {
      [`${CORE}@0.1.19`]: { name: CORE, version: '0.1.19', engines: { dsh: '>=0.2.0' } },
    });

    const result = (await moduleVersionsHandler(
      fakeContext({ ...MANAGER }, dir, undefined, runtimeAnchor(dir, '0.2.2-rc.5')),
      seam,
    )(new URLSearchParams())) as { workbench?: Record<string, unknown> };

    expect(result.workbench).toMatchObject({ installed: '0.1.18', latest: '0.1.19' });
    expect(result.workbench).not.toHaveProperty('latestBlocked');
    cleanup();
  });

  it('★ 官方版本表说这一版跟当前 dsh 不兼容 → 照给 latest，latestBlocked 带要求', async () => {
    const { dir, cleanup } = coreProfile({});
    const { seam } = shellWith(released('0.1.19'));
    const manager = {
      ...MANAGER,
      listVersions: async () => ({
        status: 'listed',
        installed: '0.1.18',
        registry: 'https://self.example/',
        attempts: [],
        omitted: 0,
        versions: [
          {
            version: '0.1.19',
            tags: [],
            prerelease: false,
            bundle: true,
            incompatible: {
              name: CORE,
              version: '0.1.19',
              runtimeVersion: '0.2.2-rc.1',
              requirements: { '@deepseek-ai/dsh-web': '9.9.9' },
            },
          },
        ],
      }),
    };

    const result = (await moduleVersionsHandler(fakeContext(manager, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(result.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      latest: '0.1.19',
      latestBlocked: {
        kind: 'incompatible',
        requirements: { '@deepseek-ai/dsh-web': '9.9.9' },
        runtimeVersion: '0.2.2-rc.1',
      },
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    cleanup();
  });

  it('★ 只有外壳这一份上去了（同批平台包还没铺到这一版）→ 不给「更新」，只记一次日志', async () => {
    resetHoldLog();
    const { dir, cleanup } = coreProfile({});
    const { seam } = shellWith({
      [CORE]: ['0.1.19'],
      ...Object.fromEntries(SIBLINGS.map((name) => [name, ['0.1.18']])),
    });
    const warned: string[] = [];
    const ctx = fakeContext({ ...MANAGER }, dir, { warn: (message) => warned.push(message) });

    const first = (await moduleVersionsHandler(ctx, seam)(new URLSearchParams())) as {
      workbench?: Record<string, unknown>;
    };
    const after = warned.length;
    const second = (await moduleVersionsHandler(ctx, seam)(new URLSearchParams())) as {
      workbench?: Record<string, unknown>;
    };

    expect(first.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    expect(second.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    expect(after).toBe(1);
    expect(warned).toHaveLength(1);
    expect(warned.join(' ')).toContain(SHARED);
    expect(warned.join(' ')).toContain(TOOLS);
    cleanup();
  });

  it('★ 这次没探通（5xx / 超时）→ 不写「还不完整」，也不给「更新」', async () => {
    resetHoldLog();
    const { dir, cleanup } = coreProfile({});
    const { seam } = shellWith(released('0.1.19'));
    const warned: string[] = [];
    const ctx = fakeContext({ ...MANAGER }, dir, { warn: (message) => warned.push(message) });
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('-shared-') || url.includes('module-tools')
        ? { ok: false, status: 503 }
        : { ok: true, status: 200 },
    );

    const result = (await moduleVersionsHandler(ctx, seam)(new URLSearchParams())) as {
      workbench?: Record<string, unknown>;
    };

    expect(result.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    expect(warned.join(' ')).toContain('没探通');
    expect(warned.join(' ')).not.toContain('还不完整');
    cleanup();
  });

  it('★ 发布完整之后（点「重新检查」强制复探）→ 「更新」回来', async () => {
    resetHoldLog();
    const { dir, cleanup } = coreProfile({});
    const source: Record<string, string[]> = {
      [CORE]: ['0.1.19'],
      ...Object.fromEntries(SIBLINGS.map((name) => [name, ['0.1.18']])),
    };
    const { seam } = shellWith(source);
    const ctx = fakeContext({ ...MANAGER }, dir);

    const before = (await moduleVersionsHandler(ctx, seam)(new URLSearchParams())) as {
      workbench?: Record<string, unknown>;
    };
    for (const name of SIBLINGS) source[name] = ['0.1.18', '0.1.19'];
    const after = (await moduleVersionsHandler(ctx, seam)(new URLSearchParams({ force: '1' }))) as {
      workbench?: Record<string, unknown>;
    };

    expect(before.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    expect(after.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      latest: '0.1.19',
      latestBlocked: { kind: 'unverified' },
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    cleanup();
  });

  it('★ 源上那份还没盘上这份新（或一样）→ 不带 latest，也不去问同批平台包', async () => {
    const { dir, cleanup } = coreProfile({ version: '0.1.19' });
    const { seam, commands } = shellWith({ [CORE]: ['0.1.18'] });

    const result = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(versionViews(commands())).toHaveLength(1);
    expect(commands().some((line) => line.includes('dependencies optionalDependencies'))).toBe(false);
    expect(result.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.19',
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    cleanup();
  });

  it('★ 盘上那份与运行中那份都报出去（差多少由界面判，不在这里替它下结论）', async () => {
    const { dir, cleanup } = coreProfile({ version: '0.1.19' });
    const { seam } = shellWith(released('0.1.19'));

    const same = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam, '0.1.19')(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(same.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.19',
      running: '0.1.19',
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });

    const swapped = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam, '0.1.18')(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(swapped.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.19',
      running: '0.1.18',
      spec: '^0.1.18',
      registryManaged: true,
      registry: 'https://self.example/',
    });
    cleanup();
  });

  it('拿不到运行中那一版（老宿主 / 读不到 package.json）→ 少一格，不瞎说', async () => {
    const { dir, cleanup } = coreProfile({ version: '0.1.19' });
    const { seam } = shellWith(released('0.1.19'));

    const result = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(Object.keys(result.workbench ?? {}).sort()).toEqual([
      'installed',
      'pkg',
      'registry',
      'registryManaged',
      'spec',
    ]);
    cleanup();
  });

  it('★ link: 装的那份 → 记成本仓那份，**不去问源**（它不从源上取，问了也没用）', async () => {
    const { dir, cleanup } = coreProfile({ spec: 'link:/Users/x/dsh-workbench/packages/core' });
    const { seam, commands } = shellWith(released('0.1.19'));

    const result = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(result.workbench).toEqual({
      pkg: CORE,
      installed: '0.1.18',
      local: true,
      spec: 'link:/Users/x/dsh-workbench/packages/core',
    });
    expect(versionViews(commands())).toEqual([]);
    cleanup();
  });

  it('profile 里没有这份 / 没有 profile 目录 → 不提这一条（不摆一行瞎猜的）', async () => {
    const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-self-mod-'));
    fs.writeFileSync(
      path.join(modRoot, 'package.json'),
      JSON.stringify({ name: 'p', dsh: { profile: { bundles: ['@a/mod'] } }, dependencies: {} }),
      'utf8',
    );
    const at = path.join(modRoot, 'node_modules', '@a', 'mod');
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(
      path.join(at, 'package.json'),
      JSON.stringify({ name: '@a/mod', version: '0.1.2', dsh: { workbench: { unit: 'mod' } } }),
      'utf8',
    );
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-self-none-'));
    fs.writeFileSync(path.join(empty, 'package.json'), JSON.stringify({ name: 'p', dependencies: {} }), 'utf8');

    const there = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, modRoot), undefined)(
      new URLSearchParams(),
    )) as { modules: unknown[]; workbench?: unknown };
    const none = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, empty), undefined)(
      new URLSearchParams(),
    )) as { workbench?: unknown };

    expect(there.modules).toHaveLength(1);
    expect(there.workbench).toBeUndefined();
    expect(none.workbench).toBeUndefined();
    fs.rmSync(modRoot, { recursive: true, force: true });
    fs.rmSync(empty, { recursive: true, force: true });
  });

  it('★ profile 里还写着工作台、盘上那份读不到 → 不再「没有这一条」，改成「装坏了」+ 救法', async () => {
    const { dir, cleanup } = declaredProfile({
      dsh: { profile: { bundles: [CORE] } },
      dependencies: { [CORE]: '^0.1.18' },
    });
    const { seam, commands } = shellWith(released('0.1.19'));

    const result = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(result.workbench).toEqual({
      pkg: CORE,
      installed: '',
      broken: true,
      rescue: `dsh plugin --profile ${path.basename(dir)} add ${CORE}@latest`,
      spec: '^0.1.18',
    });
    expect(versionViews(commands())).toEqual([]);
    cleanup();
  });

  it('★ 只在 bundles 里写着（dependencies 没这一条）→ 也算这一份还在，别当它没装', async () => {
    const { dir, cleanup } = declaredProfile({ dsh: { profile: { bundles: [CORE] } } });
    const { seam } = shellWith(released('0.1.19'));

    const result = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(result.workbench).toEqual({
      pkg: CORE,
      installed: '',
      broken: true,
      rescue: `dsh plugin --profile ${path.basename(dir)} add ${CORE}@latest`,
    });
    cleanup();
  });

  it('★ 装回来之后（盘上又读得到）→ 「装坏了」这一档自己退场，回到正常那一格', async () => {
    const { dir, cleanup } = declaredProfile({
      dsh: { profile: { bundles: [CORE] } },
      dependencies: { [CORE]: '^0.1.18' },
    });
    const { seam } = shellWith(released('0.1.18'));

    const broken = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };
    const at = path.join(dir, 'node_modules', CORE);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ name: CORE, version: '0.1.18' }), 'utf8');
    const fixed = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam)(
      new URLSearchParams(),
    )) as { workbench?: Record<string, unknown> };

    expect(broken.workbench).toMatchObject({ installed: '', broken: true });
    expect(fixed.workbench).toMatchObject({ pkg: CORE, installed: '0.1.18', spec: '^0.1.18' });
    expect(fixed.workbench?.broken).toBeUndefined();
    cleanup();
  });

  it('★ 外面那个自更新进程的现场跟着工作台那一格回（没有就少一格）', async () => {
    const { dir, cleanup } = coreProfile({});
    const { seam } = shellWith(released('0.1.18'));
    const update = {
      state: 'failed' as const,
      from: '0.1.18',
      to: '0.1.19',
      version: '0.1.18',
      at: '2026-10-23T01:00:00.000Z',
      tail: '换版没成 / 救法：dsh plugin add x',
    };

    const withUpdate = (await moduleVersionsHandler(
      fakeContext({ ...MANAGER }, dir),
      seam,
      undefined,
      () => update,
    )(new URLSearchParams())) as { selfUpdate?: Record<string, unknown> };
    const without = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam, undefined, () => undefined)(
      new URLSearchParams(),
    )) as { selfUpdate?: Record<string, unknown> };

    expect(withUpdate.selfUpdate).toEqual(update);
    expect(without.selfUpdate).toBeUndefined();
    cleanup();
  });

  it('★ marker 的每一档都原样回 —— 新加的 queued 与 restored 的原因不许在路上丢', async () => {
    const { dir, cleanup } = coreProfile({});
    const { seam } = shellWith(released('0.1.18'));

    for (const state of SELF_UPDATE_STATES) {
      const update = {
        state,
        from: '0.1.18',
        to: '0.1.19',
        version: '0.1.18',
        at: '2026-11-09T05:31:00.000Z',
        ...(state === 'restored' ? { reason: 'occupied' as const } : {}),
      };
      const payload = (await moduleVersionsHandler(
        fakeContext({ ...MANAGER }, dir),
        seam,
        undefined,
        () => update,
      )(new URLSearchParams())) as { selfUpdate?: Record<string, unknown> };

      expect(payload.selfUpdate).toEqual(update);
    }

    const queued = (await moduleVersionsHandler(fakeContext({ ...MANAGER }, dir), seam, undefined, () => ({
      state: 'queued' as const,
      from: '0.1.18',
      version: '0.1.18',
    }))(new URLSearchParams())) as { selfUpdate?: { state?: string } };
    expect(queued.selfUpdate?.state).toBe('queued');
    cleanup();
  });
});
