import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { alignWorkbenchLinks } from '@dsh-workbench/shared/host-internal/profile';
import {
  generationPointerTarget,
  rosterOf,
  writeGenerationPointer,
} from '@dsh-workbench/shared/host-internal/supply';
import { readBundleManager } from '@dsh-workbench/shared/host-internal/profile';
import { createFakeRouteHost } from '@dsh-workbench/shared/testing';

function fakeContext(manager: unknown): DshHostContext {
  return createFakeRouteHost({ known: { pluginManager: manager } }).ctx;
}

const MANAGER = {
  installBundle: async () => ({ application: 'applied', stage: 'install', changed: true, target: 'x' }),
  removeBundle: async () => ({ application: 'applied', stage: 'remove', changed: true, target: 'x' }),
};

describe('bundle manager：唯一那条 pluginManager 适配缝', () => {
  it('服务不在 / 缺写方法 → 没有适配缝，而不是半条', () => {
    expect(readBundleManager(fakeContext(undefined))).toBeUndefined();
    expect(readBundleManager(fakeContext({ listBundles: async () => [] }))).toBeUndefined();
    expect(readBundleManager(fakeContext({ installBundle: async () => ({}) }))).toBeUndefined();
  });

  it('registries()：registry 可以是 null（= pnpm 自己配的源）；方法不在就回 null', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        registries: async () => ({
          registry: null,
          fallbackRegistries: ['https://r.example/', 7],
          resolved: 'https://registry.npmmirror.com/',
        }),
      }),
    );
    expect(await manager?.registries()).toEqual({
      registry: null,
      fallbackRegistries: ['https://r.example/'],
      resolved: 'https://registry.npmmirror.com/',
    });

    const bare = readBundleManager(fakeContext(MANAGER));
    expect(await bare?.registries()).toBeNull();
  });

  it('inspect()：accepted 只带有的字段，registry 为 null 也认', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        inspect: async (spec: string, options?: { registry?: string | null }) => ({
          status: 'accepted',
          kind: 'registry',
          name: spec,
          version: '0.3.1',
          bundle: true,
          registry: options?.registry ?? null,
        }),
      }),
    );
    expect(await manager?.inspect('@dsh-workbench/module-hello', null)).toEqual({
      status: 'accepted',
      kind: 'registry',
      name: '@dsh-workbench/module-hello',
      version: '0.3.1',
      bundle: true,
      registry: null,
    });
  });

  it('inspect()：refused 的 problem 不在表里就落到 unknown，非法 registries 丢掉', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        inspect: async () => ({
          status: 'refused',
          problem: 'something-new',
          reason: '源上没有这个包',
          registries: ['https://a.example/', null, 5],
        }),
      }),
    );
    expect(await manager?.inspect('nope')).toEqual({
      status: 'refused',
      problem: 'unknown',
      reason: '源上没有这个包',
      registries: ['https://a.example/', null],
    });
  });

  it('inspect()：看不懂的回答回 null，不瞎猜', async () => {
    const manager = readBundleManager(fakeContext({ ...MANAGER, inspect: async () => ({ status: 'weird' }) }));
    expect(await manager?.inspect('x')).toBeNull();
    expect(await readBundleManager(fakeContext(MANAGER))?.inspect('x')).toBeNull();
  });

  it('★ 要重启时把 dsh 给的理由一起带回来（不认识的理由丢掉，不许原样塞给界面）', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        installBundle: async (spec: string) => ({
          application: 'restart-required',
          stage: 'install',
          changed: true,
          target: spec,
          bundle: spec,
          restartReason: 'no-hmr',
        }),
      }),
    );
    const change = await manager?.install({ spec: '@dsh-workbench/module-hello@0.1.3' });
    expect(change?.restartReason).toBe('no-hmr');

    const odd = readBundleManager(
      fakeContext({
        ...MANAGER,
        installBundle: async (spec: string) => ({
          application: 'restart-required',
          stage: 'install',
          changed: true,
          target: spec,
          bundle: spec,
          restartReason: 'vibes',
        }),
      }),
    );
    expect((await odd?.install({ spec: '@dsh-workbench/module-hello@0.1.3' }))?.restartReason).toBeUndefined();
  });

  it('install()：spec / registry / requestId / approvedBuilds 原样透传，结果归一', async () => {
    const seen: unknown[] = [];
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        installBundle: async (spec: string, options: unknown) => {
          seen.push({ spec, options });
          return {
            application: 'restart-required',
            stage: 'install',
            changed: true,
            target: spec,
            bundle: spec,
            restartReason: 'package-moved',
            warnings: ['x'],
          };
        },
      }),
    );
    const change = await manager?.install({
      spec: '@dsh-workbench/module-hello@0.1.3',
      registry: 'https://r.example/',
      requestId: 'req-1',
      approvedBuilds: ['esbuild'],
    });
    expect(seen).toEqual([
      {
        spec: '@dsh-workbench/module-hello@0.1.3',
        options: { registry: 'https://r.example/', requestId: 'req-1', approvedBuilds: ['esbuild'] },
      },
    ]);
    expect(change).toEqual({
      application: 'restart-required',
      stage: 'install',
      changed: true,
      target: '@dsh-workbench/module-hello@0.1.3',
      bundle: '@dsh-workbench/module-hello@0.1.3',
      restartReason: 'package-moved',
    });
  });

  it('install()：失败态把归因带全（错误码 / pnpm 结果 / 待批构建脚本 / 卡在哪一侧）', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        installBundle: async () => ({
          application: 'failed',
          stage: 'install',
          changed: false,
          target: 'x',
          error: { code: 'incompatible-version', diagnostic: 'peer 不匹配' },
          packageResult: { exitCode: 1, output: 'ERR', truncated: true, logPath: '/tmp/pnpm.log', kind: 'build-blocked' },
          pendingBuilds: ['esbuild', 7],
          failedAt: 'registry',
        }),
      }),
    );
    expect(await manager?.install({ spec: 'x' })).toEqual({
      application: 'failed',
      stage: 'install',
      changed: false,
      target: 'x',
      errorCode: 'incompatible-version',
      errorDetail: 'peer 不匹配',
      packageResult: { exitCode: 1, output: 'ERR', truncated: true, logPath: '/tmp/pnpm.log', kind: 'build-blocked' },
      pendingBuilds: ['esbuild'],
      failedAt: 'registry',
    });
  });

  it('install()：application 不在那五个里 ⇒ 返回 null（宁可说"看不懂"，也不编一个状态）', async () => {
    const manager = readBundleManager(fakeContext({ ...MANAGER, installBundle: async () => ({ application: '?' }) }));
    expect(await manager?.install({ spec: 'x' })).toBeNull();
  });

  it('remove()：走 removeBundle，结果同样归一', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        removeBundle: async (name: string) => ({
          application: 'failed',
          stage: 'remove',
          changed: false,
          target: name,
          error: { code: 'bundle-in-use' },
        }),
      }),
    );
    expect(await manager?.remove('@dsh-workbench/module-hello')).toEqual({
      application: 'failed',
      stage: 'remove',
      changed: false,
      target: '@dsh-workbench/module-hello',
      errorCode: 'bundle-in-use',
    });
  });

  it('cancel()：三种取值照抄；方法不在就回 null', async () => {
    const manager = readBundleManager(
      fakeContext({ ...MANAGER, cancelInstall: async () => ({ status: 'too-late' }) }),
    );
    expect(await manager?.cancel('req-1')).toBe('too-late');
    expect(await readBundleManager(fakeContext(MANAGER))?.cancel('req-1')).toBeNull();
    const weird = readBundleManager(fakeContext({ ...MANAGER, cancelInstall: async () => ({ status: 'nope' }) }));
    expect(await weird?.cancel('req-1')).toBeNull();
  });

  it('listVersions()：listed 的版本条目归一，缺字段不编；方法不在就 null', async () => {
    const seen: unknown[] = [];
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        listVersions: async (name: string, options: unknown) => {
          seen.push({ name, options });
          return {
            status: 'listed',
            installed: '0.2.0',
            registry: 'https://r.example/',
            attempts: [{ registry: 'https://r.example/' }, { registry: 'https://fallback.example/', problem: 'network', reason: '超时' }, { registry: 9 }],
            omitted: 3,
            versions: [
              {
                version: '0.3.0',
                publishedAt: '2026-11-01T00:00:00.000Z',
                tags: ['latest', 7],
                prerelease: false,
                bundle: true,
                deprecated: '换 0.4',
                incompatible: { name: 'x', version: '0.3.0', runtimeVersion: '0.2.2-rc.1', requirements: { '@deepseek-ai/dsh-web': '0.3.0', bad: 1 } },
              },
              { version: '0.4.0-beta.1', tags: ['next'], prerelease: true, bundle: false },
              { version: '' },
            ],
          };
        },
      }),
    );
    expect(await manager?.listVersions('@dsh-workbench/module-hello', 'https://r.example/')).toEqual({
      status: 'listed',
      installed: '0.2.0',
      registry: 'https://r.example/',
      attempts: [
        { registry: 'https://r.example/' },
        { registry: 'https://fallback.example/', problem: 'network', reason: '超时' },
      ],
      omitted: 3,
      versions: [
        {
          version: '0.3.0',
          publishedAt: '2026-11-01T00:00:00.000Z',
          tags: ['latest'],
          prerelease: false,
          bundle: true,
          deprecated: '换 0.4',
          incompatible: { name: 'x', version: '0.3.0', runtimeVersion: '0.2.2-rc.1', requirements: { '@deepseek-ai/dsh-web': '0.3.0' } },
        },
        { version: '0.4.0-beta.1', tags: ['next'], prerelease: true, bundle: false },
      ],
    });
    expect(seen).toEqual([
      { name: '@dsh-workbench/module-hello', options: { registry: 'https://r.example/' } },
    ]);
    expect(await readBundleManager(fakeContext(MANAGER))?.listVersions('x')).toBeNull();
  });

  it('listVersions()：refused 的 problem 不在表里就落到 unknown', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        listVersions: async () => ({ status: 'refused', problem: 'something-new', reason: '不是第三方 registry 包', attempts: [] }),
      }),
    );
    expect(await manager?.listVersions('x')).toEqual({
      status: 'refused',
      problem: 'unknown',
      reason: '不是第三方 registry 包',
      attempts: [],
    });
  });

  it('updateBundle()：from/to/step/result/restore 归一，check 阶段的 incompatible 带出来', async () => {
    const seen: unknown[] = [];
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        updateBundle: async (name: string, version: string, options: unknown) => {
          seen.push({ name, version, options });
          return {
            from: '0.2.0',
            to: version,
            step: 'install',
            result: { application: 'failed', stage: 'install', changed: false, target: name, error: { code: 'incompatible-version' } },
            restore: { application: 'applied', stage: 'install', changed: true, target: name, version: '0.2.0' },
          };
        },
      }),
    );
    expect(await manager?.updateBundle('@dsh-workbench/module-hello', '0.3.0', { registry: 'https://r.example/', requestId: 'req-9' })).toEqual({
      from: '0.2.0',
      to: '0.3.0',
      step: 'install',
      change: { application: 'failed', stage: 'install', changed: false, target: '@dsh-workbench/module-hello', errorCode: 'incompatible-version' },
      restore: { application: 'applied', stage: 'install', changed: true, target: '@dsh-workbench/module-hello', version: '0.2.0' },
    });
    expect(seen).toEqual([
      { name: '@dsh-workbench/module-hello', version: '0.3.0', options: { registry: 'https://r.example/', requestId: 'req-9' } },
    ]);
    const badStep = readBundleManager(
      fakeContext({ ...MANAGER, updateBundle: async () => ({ from: 'a', to: 'b', step: 'vibes', result: {} }) }),
    );
    expect(await badStep?.updateBundle('x', '1.0.0')).toBeNull();
    expect(await readBundleManager(fakeContext(MANAGER))?.updateBundle('x', '1.0.0')).toBeNull();
  });

  it('install() 的 incompatible 记录跟着失败一起回来；waitForInstall 也归一', async () => {
    const manager = readBundleManager(
      fakeContext({
        ...MANAGER,
        installBundle: async () => ({
          application: 'failed',
          stage: 'install',
          changed: false,
          target: 'x',
          error: { code: 'incompatible-version', incompatible: [{ name: 'x', version: '0.3.0', runtimeVersion: '0.2.2-rc.1', requirements: { '@deepseek-ai/dsh-web': '0.3.0' } }] },
        }),
        waitForInstall: async (requestId: string) => ({ application: 'applied', stage: 'install', changed: true, target: requestId }),
      }),
    );
    expect((await manager?.install({ spec: 'x' }))?.incompatible).toEqual([
      { name: 'x', version: '0.3.0', runtimeVersion: '0.2.2-rc.1', requirements: { '@deepseek-ai/dsh-web': '0.3.0' } },
    ]);
    expect(await manager?.waitForInstall('req-1')).toEqual({
      application: 'applied',
      stage: 'install',
      changed: true,
      target: 'req-1',
    });
    expect(await readBundleManager(fakeContext(MANAGER))?.waitForInstall('req-1')).toBeNull();
  });
});
const roots: string[] = [];

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function profileWithGeneration(): { ctx: DshHostContext; profile: string; installed: string; running: string } {
  const root = mkdtempSync(join(tmpdir(), 'wb-align-'));
  roots.push(root);
  const profile = join(root, 'profiles', 'workbench');
  const versions = join(root, 'workbench', 'versions');
  const installed = join(versions, '1.5.0');
  const running = join(versions, '1.6.0');
  for (const [dir, version] of [
    [installed, '1.5.0'],
    [running, '1.6.0'],
  ] as const) {
    const pkg = join(dir, 'node_modules', '@dsh-workbench', 'core');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), `${JSON.stringify({ name: '@dsh-workbench/core', version })}\n`);
  }
  mkdirSync(join(profile, 'node_modules', '@dsh-workbench'), { recursive: true });
  writeFileSync(
    join(profile, 'package.json'),
    `${JSON.stringify({
      name: 'dsh-profile-workbench',
      private: true,
      dependencies: {
        '@dsh-workbench/core': `link:${relative(profile, join(installed, 'node_modules', '@dsh-workbench', 'core')).split('\\').join('/')}`,
      },
    }, undefined, 2)}\n`,
  );
  symlinkSync(
    join(installed, 'node_modules', '@dsh-workbench', 'core'),
    join(profile, 'node_modules', '@dsh-workbench', 'core'),
    'junction',
  );
  writeGenerationPointer(profile, installed);
  return {
    ctx: { get: (name: string) => (name === 'profileContext' ? { dir: profile } : undefined) } as unknown as DshHostContext,
    profile,
    installed,
    running,
  };
}

describe('alignWorkbenchLinks：装模块前只在「已装 == 正在跑」时对齐', () => {
  it('★ 升级后没重启（已装新版、跑着旧版）→ 指针不回退、清单不动', () => {
    const { ctx, profile, installed, running } = profileWithGeneration();
    const manifest = readFileSync(join(profile, 'package.json'), 'utf8');

    alignWorkbenchLinks(ctx, running);

    expect(generationPointerTarget(profile)).toBe(installed);
    expect(readFileSync(join(profile, 'package.json'), 'utf8')).toBe(manifest);
    expect(rosterOf(profile).packageOf('@dsh-workbench/core').profilePackage?.version).toBe('1.5.0');
  });

  it('已装 == 正在跑 → 就地对齐到指针（清单改成不稳版本号的 spec）', () => {
    const { ctx, profile, installed } = profileWithGeneration();

    alignWorkbenchLinks(ctx, installed);

    expect(generationPointerTarget(profile)).toBe(installed);
    const deps = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')).dependencies as Record<string, string>;
    expect(deps['@dsh-workbench/core']).toBe('link:.dsh-workbench/current/node_modules/@dsh-workbench/core');
    expect(existsSync(join(profile, '.dsh-workbench', 'current', 'node_modules', '@dsh-workbench', 'core'))).toBe(true);
  });
});
