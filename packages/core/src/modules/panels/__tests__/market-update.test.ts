import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeSupplyPort, createFakeShell } from '@dsh-workbench/shared/testing';
import { fakeSeamOf } from '@dsh-workbench/shared/testing';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { BundleManager } from '@dsh-workbench/shared/host-internal/adapters';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { UnitCapability } from '@dsh-workbench/shared/host-internal/base';
import { rosterOf } from '@dsh-workbench/shared/host-internal/supply';
import { createMarketService as createMarketServiceOf, type BundleInstallOutcome, type MarketService } from '../model/market-routes/market';

const createMarketService = (
  options: Omit<Parameters<typeof createMarketServiceOf>[0], 'readPrereleaseChannels'> & {
    readPrereleaseChannels?: Parameters<typeof createMarketServiceOf>[0]['readPrereleaseChannels'];
  },
) =>
  createMarketServiceOf({ ...options, readPrereleaseChannels: options.readPrereleaseChannels ?? (() => []) });

async function bundleOutcomeOf(market: MarketService, unit: string): Promise<BundleInstallOutcome> {
  const result = await market.updateBundle(unit);
  expect(result.kind).toBe('bundle');
  if (result.kind !== 'bundle') throw new Error('expected bundle result');
  return result.outcome;
}

const plainUnit: UnitManifest = {
  id: 'hello',
  titleKey: 'hello.mine', card: { order: 10 },
  tools: [],
  host: { inject: [] },
};

const change = (over: Partial<BundleChange> = {}): BundleChange => ({
  application: 'applied',
  stage: 'install',
  changed: true,
  target: '@dsh-workbench/module-issues',
  bundle: '@dsh-workbench/module-issues',
  ...over,
});

function bundlesOf(over: Partial<BundleManager> = {}): BundleManager {
  return {
    registries: async () => null,
    inspect: async () => null,
    install: async () => change(),
    remove: async () => change({ stage: 'remove' }),
    cancel: async () => 'cancelled',
    ...over,
  };
}

const isModule = (unitId: string): InstalledModule => ({
  kind: 'module',
  pkg: '@dsh-workbench/module-issues',
  unit: unitId,
  version: '0.1.0',
});

const roster = (extra: { local?: boolean } = {}) => [
  { pkg: '@dsh-workbench/module-issues', unit: 'issues', version: '0.1.0', ...extra },
];

describe('升模块包（行上的「更新」）：有包就升包，没包就交回老的供给升级', () => {
  it('★ 出过包的模块 → 拿包名装最新版（不带版本号 = 让源决定最新）', async () => {
    const asked: string[] = [];
    let version = '0.1.0';
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async (request) => {
          asked.push(request.spec);
          version = '0.1.1';
          return change({ bundle: request.spec });
        },
      }),
      installed: () => ({ ...isModule('issues'), version }),
      modules: () => roster(),
    });

    const outcome = await bundleOutcomeOf(market, 'issues');

    expect(asked).toEqual(['@dsh-workbench/module-issues']);
    expect(outcome?.change.stage).toBe('install');
    expect(outcome?.change.application).toBe('applied');
    expect(outcome?.module).toMatchObject({ kind: 'module', version: '0.1.1' });
  });

  it('★ dsh 开着热更新时同一个包不许就地覆盖（already-installed）→ 先卸再装', async () => {
    const did: string[] = [];
    let present = true;
    let version = '0.1.0';
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async (request) => {
          did.push(`install ${request.spec}`);
          if (present) return change({ application: 'failed', changed: false, errorCode: 'already-installed' });
          present = true;
          version = '0.1.1';
          return change({ bundle: request.spec });
        },
        remove: async (name) => {
          did.push(`remove ${name}`);
          present = false;
          return change({ stage: 'remove' });
        },
      }),
      installed: () =>
        present
          ? { ...isModule('issues'), version }
          : { kind: 'unknown', pkg: '@dsh-workbench/module-issues' },
      modules: () => roster(),
    });

    const outcome = await bundleOutcomeOf(market, 'issues');

    expect(did).toEqual([
      'install @dsh-workbench/module-issues',
      'remove @dsh-workbench/module-issues',
      'install @dsh-workbench/module-issues',
    ]);
    expect(outcome?.change.application).toBe('applied');
    expect(outcome?.module).toMatchObject({ kind: 'module', version: '0.1.1' });
  });

  it('★ 跑完版本没动 → 不许回 applied，照实给 no-change（界面拿它说「更新失败」）', async () => {
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async (request) => change({ bundle: request.spec }),
      }),
      installed: () => isModule('issues'),
      modules: () => roster(),
    });

    const outcome = await bundleOutcomeOf(market, 'issues');

    expect(outcome?.change.application).toBe('failed');
    expect(outcome?.change.errorCode).toBe('no-change');
    expect(outcome?.change.errorDetail).toContain('0.1.0');
  });

  it('★ 新版没装成、盘上还读不到它了 → 把旧版装回去，别让一次更新把模块弄丢', async () => {
    const asked: string[] = [];
    let present = true;
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async (request) => {
          asked.push(request.spec);
          if (request.spec.endsWith('@0.1.0')) {
            present = true;
            return change({ bundle: '@dsh-workbench/module-issues' });
          }
          if (present) return change({ application: 'failed', changed: false, errorCode: 'already-installed' });
          return change({ application: 'failed', changed: false, errorCode: 'network' });
        },
        remove: async () => {
          present = false;
          return change({ stage: 'remove' });
        },
      }),
      installed: () =>
        present
          ? isModule('issues')
          : { kind: 'unknown', pkg: '@dsh-workbench/module-issues' },
      modules: () => roster(),
    });

    const outcome = await bundleOutcomeOf(market, 'issues');

    expect(asked.at(-1)).toBe('@dsh-workbench/module-issues@0.1.0');
    expect(outcome?.restored).toBe('0.1.0');
    expect(outcome?.module).toMatchObject({ kind: 'module', version: '0.1.0' });
    expect(outcome?.change.application).toBe('failed');
  });

  it('★ 旧版卸不掉 → 不硬装第二遍，照实把卸载那一步的失败交出去', async () => {
    const did: string[] = [];
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async () => {
          did.push('install');
          return change({ application: 'failed', changed: false, errorCode: 'already-installed' });
        },
        remove: async () => {
          did.push('remove');
          return change({ stage: 'remove', application: 'failed', errorCode: 'not-removable' });
        },
      }),
      installed: () => isModule('issues'),
      modules: () => roster(),
    });

    const outcome = await bundleOutcomeOf(market, 'issues');

    expect(did).toEqual(['install', 'remove']);
    expect(outcome?.change).toMatchObject({ stage: 'remove', errorCode: 'not-removable' });
  });

  it('★ 装得进去（这份 profile 没开热更新）→ 一条卸载都不发', async () => {
    const did: string[] = [];
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async (request) => {
          did.push(`install ${request.spec}`);
          return change({ bundle: request.spec });
        },
        remove: async (name) => {
          did.push(`remove ${name}`);
          return change({ stage: 'remove' });
        },
      }),
      installed: () => isModule('issues'),
      modules: () => roster(),
    });

    await market.updateBundle('issues');

    expect(did).toEqual(['install @dsh-workbench/module-issues']);
  });

  it('★ 装了本地那一份（link:）的模块不给升：升它就等于把 link 换成源上那份', async () => {
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async () => {
          throw new Error('本地那份不该去碰管理器');
        },
      }),
      modules: () => roster({ local: true }),
    });

    await expect(market.updateBundle('issues')).rejects.toThrow(/本地/);
  });

  it('★ 模块自己声明了源 → 带上那个源 + 查到的版本（不带源就会去默认源找内网包，必然找不到）', async () => {
    const asked: { spec: string; registry?: string | null }[] = [];
    const fake = createFakeShell([{ stdout: '0.1.3' }]);
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      bundles: bundlesOf({
        install: async (request) => {
          asked.push({ spec: request.spec, registry: request.registry });
          return change({ bundle: '@dsh-workbench/module-issues' });
        },
      }),
      installed: () => ({
        kind: 'module',
        pkg: '@dsh-workbench/module-issues',
        unit: 'issues',
        version: '0.1.2',
        registry: 'https://npm.example.test/team/npm',
      }),
      modules: () => roster(),
      seam: fakeSeamOf(fake.shell),
    });

    const outcome = await bundleOutcomeOf(market, 'issues');

    expect(asked).toEqual([
      { spec: '@dsh-workbench/module-issues@0.1.3', registry: 'https://npm.example.test/team/npm' },
    ]);
    expect(fake.commands()[0]).toContain('https://npm.example.test/team/npm');
    expect(outcome?.change.stage).toBe('install');
  });

  it('★ 升模块也把它的供给一起升（供给有新版本不该留在那儿）', async () => {
    const fake = createFakeShell([{ stdout: '0.1.3' }, { stdout: '' }]);
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [
        {
          ...plainUnit,
          id: 'issues',
          needs: [
            {
              kind: 'lib',
              name: 'opencli-workflow',
              version: '1.1.24',
              purpose: '跑工作流',
              sources: [
                {
                  kind: 'npm',
                  registryEnv: 'WB_TEST_REGISTRY',
                  registryDefault: 'https://registry.example.test/',
                },
              ],
            },
          ],
        },
      ],
      probe: async () => ({
        unit: 'issues',
        status: 'ok',
        needs: [
          {
            id: 'lib:opencli-workflow',
            kind: 'lib',
            name: 'opencli-workflow',
            status: 'outdated',
            detail: '跑工作流',
            installed: '1.1.24',
            latest: '1.1.30',
          },
        ],
        detail: '假探测',
      }),
      seam: fakeSeamOf(fake.shell),
      bundles: bundlesOf({ install: async () => change() }),
      installed: () => ({
        kind: 'module',
        pkg: '@dsh-workbench/module-issues',
        unit: 'issues',
        version: '0.1.2',
      }),
      modules: () => roster(),
    });

    await market.updateBundle('issues');

    expect(fake.commands().some((line) => line.includes('opencli-workflow'))).toBe(true);
  });

  it('★ 升模块顺带刷新依赖失败 → 结果里带 depRefresh，不装作成功', async () => {
    const market = createMarketService({ supply: fakeSupplyPort(),

      command: 'opencli',      manifests: [],
      probe: async () => ({
        unit: 'issues',
        status: 'outdated',
        needs: [],
        detail: '源上还有新版',
      }),
      seam: fakeSeamOf(createFakeShell([]).shell),
      bundles: bundlesOf({ install: async () => change() }),
      installed: () => ({
        kind: 'module',
        pkg: '@dsh-workbench/module-issues',
        unit: 'issues',
        version: '0.1.2',
      }),
      modules: () => roster(),
    });

    const outcome = await bundleOutcomeOf(market, 'issues');

    expect(outcome?.depRefresh?.state).toBe('failed');
    expect(outcome?.depRefresh?.reason.length ?? 0).toBeGreaterThan(0);
  });

  it('没出包的老模块 → 交回 null（由分发走老路：升它的 opencli 供给）', async () => {
    const market = createMarketService({ supply: fakeSupplyPort(), command: 'opencli', manifests: [], bundles: bundlesOf(), modules: () => [] });
    expect(await market.updateBundle('issues')).toMatchObject({ kind: 'module' });
  });

  it('连模块花名册都没有 → 也是 null（不是抛）', async () => {
    const market = createMarketService({ supply: fakeSupplyPort(), command: 'opencli', manifests: [], bundles: bundlesOf() });
    expect(await market.updateBundle('issues')).toMatchObject({ kind: 'module' });
  });
});

describe('更新到新版：新版清单里新加的依赖要跟着装上', () => {
  const PKG = '@acme/module-gitops';
  const UNIT = 'gitops';

  function profileOf(): string {
    const dir = mkdtempSync(join(tmpdir(), 'wb-update-supply-'));
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'p', dependencies: { [PKG]: '1.0.0' } }),
      'utf8',
    );
    writeFileSync(join(dir, 'cordis.patch.yml'), `- insert:\n    - id: wb-mod\n      name: '${PKG}'\n`, 'utf8');
    const pkgDir = join(dir, 'node_modules', '@acme', 'module-gitops');
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: PKG,
        version: '1.1.0',
        dsh: {
          workbench: {
            apiVersion: 3,
            unit: UNIT,
            title: { zh: 'GitOps', en: 'GitOps' },
            card: null,
            tools: [],
            host: { inject: [] },
            needs: [
              {
                kind: 'extension',
                runtime: 'opencli',
                name: 'coding',
                commands: ['gitops'],
                purpose: '跑平台命令',
                sources: [{ kind: 'git', url: 'git@x:coding.git' }],
              },
            ],
          },
        },
      }),
      'utf8',
    );
    return dir;
  }

  it('★ 换完包按盘上新清单补上 coding：不是只升版本，也不等重启后手点安装依赖', async () => {
    const dir = profileOf();
    const fake = createFakeShell([{ stdout: '' }, { stdout: '' }]);
    const capability = (): UnitCapability => {
      const done = fake.commands().some((line) => line.includes('coding'));
      return {
        unit: UNIT,
        status: done ? 'ok' : 'missing',
        needs: done
          ? []
          : [
              {
                id: 'extension:coding',
                kind: 'extension',
                name: 'coding',
                status: 'missing',
                detail: '缺插件 coding',
                provision: 'ready',
                command: "'opencli' plugin install 'git@x:coding.git'",
              },
            ],
        detail: '假探测',
      };
    };
    const installed: InstalledModule = { kind: 'module', pkg: PKG, unit: UNIT, version: '1.1.0' };
    const supply = {
      env: {},
      modules: {
        installedRoster: () => rosterOf(dir),
        packageRouteOf: async () => ({ kind: 'dsh-module', pkg: PKG }),
        buildPolicyDirs: () => [],
        isolatedRoot: () => join(tmpdir(), 'wb-update-supply-root'),
        isolatedHome: () => join(tmpdir(), 'wb-update-supply-home'),
      },
    } as unknown as SupplyPort;
    const market = createMarketService({
      command: 'opencli',
      manifests: [
        { id: UNIT, titleKey: 'gitops.mine', card: { order: 10 }, tools: [], host: { inject: [] } },
      ],
      probe: async () => capability(),
      seam: fakeSeamOf(fake.shell, { allowHost: true }),
      bundles: bundlesOf(),
      installed: () => installed,
      modules: () => rosterOf(dir).modules(),
      profileDir: dir,
      supply,
    });

    const outcome = await market.replaceBundle(`${PKG}@1.1.0`);

    expect(outcome.change.application).toBe('applied');
    expect(fake.commands()).toEqual(["'opencli' plugin install 'git@x:coding.git'"]);
    expect(outcome.supply).toMatchObject({ state: 'installed' });
  });
});
