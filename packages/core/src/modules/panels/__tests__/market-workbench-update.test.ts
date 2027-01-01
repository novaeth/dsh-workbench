import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { call, fakeBundles, harness } from './market-tools-harness';
import { updateWorkbenchOnce as updateWorkbenchOnceOf, type WorkbenchUpdateInput } from '../model/market-transaction/market-workbench-update';
import { marketRuntimeOf, type MarketRuntimeFixtureOptions } from './market-runtime-fixture';
import { type SelfUpdateRequest } from '@dsh-workbench/shared/host-internal/adapters';
import { setUserRegistry } from '@dsh-workbench/shared/host-internal/supply';
import { fakeSupplyPort, createFakeShell } from '@dsh-workbench/shared/testing';
import { fakeSeamOf } from '@dsh-workbench/shared/testing';
import { MODULES_UPDATE_WORKBENCH_TOOL } from '../unit';

type LegacyWorkbenchOptions = MarketRuntimeFixtureOptions &
  Pick<WorkbenchUpdateInput, 'asked' | 'profileRegistry' | 'running' | 'dshVersion'> & {
    readonly manager?: WorkbenchUpdateInput['manager'];
  };

const updateWorkbenchOnce = (options: LegacyWorkbenchOptions) =>
  updateWorkbenchOnceOf(
    marketRuntimeOf({
      ...options,
      readPrereleaseChannels: options.readPrereleaseChannels ?? (() => []),
    }),
    {
      asked: options.asked,
      profileRegistry: options.profileRegistry,
      running: options.running,
      dshVersion: options.dshVersion,
      manager: options.manager,
    },
  );

const CLOSURE = [
  '@dsh-workbench/adapter-probe',
  '@dsh-workbench/adapter-runtime',
  '@dsh-workbench/adapter-supply',
  '@dsh-workbench/adapters-default',
  '@dsh-workbench/core',
  '@dsh-workbench/shared',
];

beforeEach(() => {
});

describe('workbench_modules_update_workbench（工作台自己那一份）', () => {
  it('★ 工作台自己也能升，但换的是"自己站的这块地板"：交给外部执行器，回 restart-required', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
    });

    const payload = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {});

    expect(h.selfUpdates).toEqual([
      {
        dshHome: '/tmp/dsh-home',
        profile: 'workbench',
        pkg: '@dsh-workbench/core',
        from: '0.1.18',
        to: '0.1.19',
        registry: 'https://r.example/',
        pinned: true,
        packages: CLOSURE,
      },
    ]);
    expect(payload.change).toMatchObject({ stage: 'install', target: '@dsh-workbench/core@0.1.19' });
    expect((payload.change as { application?: string }).application).toBe('restart-required');
  });

  it('★ 工作台有按包注册表：自更新请求带上它', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://mine.example/' }),
      npmLatest: '0.1.19',
    });

    await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {});

    expect(h.selfUpdates[0]).toMatchObject({ registry: 'https://mine.example/' });
  });

  it('★ 这一跳永远是"要重启一次"：换的是自己这块地板，重启归用户', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles({
        install: async () => ({
          application: 'applied',
          stage: 'install',
          changed: true,
          target: '@dsh-workbench/core@latest',
          bundle: '@dsh-workbench/core',
        }),
      }),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
    });

    const payload = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {});

    expect((payload.change as { application?: string }).application).toBe('restart-required');
    expect(String(payload.text)).toContain('要重启一次 dsh 才生效');
    expect(String(payload.text)).toContain('不要自行重启');
  });

  it('★ 工作台那一行一条卸载都不发、管理器也不碰 —— 谁都不许把自己那一行摘掉', async () => {
    const did: string[] = [];
    const h = harness({
      manifests: [],
      bundles: fakeBundles({
        install: async (request) => {
          did.push(`install ${request.spec}`);
          return {
            application: 'failed',
            stage: 'install',
            changed: false,
            target: request.spec,
            errorCode: 'already-installed',
          };
        },
        remove: async (name) => {
          did.push(`remove ${name}`);
          return { application: 'applied', stage: 'remove', changed: true, target: name };
        },
      }),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
    });

    const payload = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {});

    expect(did).toEqual([]);
    expect(h.selfUpdates).toHaveLength(1);
    expect((payload.change as { application?: string }).application).toBe('restart-required');
  });

  it('★ 官方版本表说这一版跟当前 dsh 不兼容 → 不启动外部换版，给一句人话', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles({
        listVersions: async () => ({
          status: 'listed',
          installed: '0.1.18',
          registry: 'https://r.example/',
          attempts: [],
          omitted: 0,
          versions: [
            {
              version: '0.1.19',
              tags: [],
              prerelease: false,
              bundle: true,
              incompatible: {
                name: '@dsh-workbench/core',
                version: '0.1.19',
                runtimeVersion: '0.2.2-rc.1',
                requirements: { '@deepseek-ai/dsh-web': '9.9.9' },
              },
            },
          ],
        }),
      }),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
    });

    await expect(call(h, MODULES_UPDATE_WORKBENCH_TOOL, {})).rejects.toThrow(/先升级 dsh/);
    expect(h.selfUpdates).toEqual([]);
  });

  it('★ 拿不到 DSH_HOME 或工作台配置名称 → 不硬来，给一句能照做的人话', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18' }),
      profileName: null,
    });

    await expect(call(h, MODULES_UPDATE_WORKBENCH_TOOL, {})).rejects.toThrow(/工作台配置名称/);
    expect(h.selfUpdates).toEqual([]);
  });

  it('★ 问到了源上的版本就装那一版（界面显示的那个版本，就是装下去的那个）', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
    });

    const payload = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {});

    expect(h.fake.commands().some((line) => line.includes('npm view') && line.includes('https://r.example/'))).toBe(
      true,
    );
    expect(payload.change).toMatchObject({ target: '@dsh-workbench/core@0.1.19' });
    expect(h.selfUpdates).toEqual([
      {
        dshHome: '/tmp/dsh-home',
        profile: 'workbench',
        pkg: '@dsh-workbench/core',
        from: '0.1.18',
        to: '0.1.19',
        registry: 'https://r.example/',
        pinned: true,
        packages: CLOSURE,
      },
    ]);
  });

  it('★ 打开非正式版本后，更新工作台装的是版本表里最新的 rc', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
      npmVersions: ['0.1.19', '0.1.20-beta.0', '0.1.21-rc.0'],
      prereleaseChannels: ['rc'],
    });

    const payload = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {});

    expect(payload.change).toMatchObject({ target: '@dsh-workbench/core@0.1.21-rc.0' });
    expect(h.selfUpdates).toEqual([
      {
        dshHome: '/tmp/dsh-home',
        profile: 'workbench',
        pkg: '@dsh-workbench/core',
        from: '0.1.18',
        to: '0.1.21-rc.0',
        registry: 'https://r.example/',
        pinned: true,
        packages: CLOSURE,
      },
    ]);
  });

  it('★ 打开非正式版本后，源上只有更新的 beta → 仍装稳定版', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
      npmVersions: ['0.1.19', '0.1.20-beta.0'],
      prereleaseChannels: ['rc'],
    });

    const payload = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {});

    expect(payload.change).toMatchObject({ target: '@dsh-workbench/core@0.1.19' });
    expect(h.selfUpdates).toEqual([
      {
        dshHome: '/tmp/dsh-home',
        profile: 'workbench',
        pkg: '@dsh-workbench/core',
        from: '0.1.18',
        to: '0.1.19',
        registry: 'https://r.example/',
        pinned: true,
        packages: CLOSURE,
      },
    ]);
  });

  it('★ 源上只铺开了外壳那一份 → 一个字符都不装，给一句能照做的人话', async () => {
    const tried: string[] = [];
    const h = harness({
      manifests: [],
      bundles: fakeBundles({
        install: async (request) => {
          tried.push(request.spec);
          return { application: 'applied', stage: 'install', changed: true, target: request.spec };
        },
      }),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
      npmMissing: ['@dsh-workbench/module-tools'],
    });

    const failed = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {}).catch((error: Error) => error.message);

    expect(tried).toEqual([]);
    expect(String(failed)).toContain('还不完整');
    expect(String(failed)).toContain('@dsh-workbench/module-tools');
    expect(String(failed)).toContain('重新检查');
  });

  it('★ 源上没探通（超时 / 网络错）→ 不说是缺包，给「没探通」的人话', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.19',
      npmUnconfirmed: ['@dsh-workbench/module-tools'],
    });

    const failed = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {}).catch((error: Error) => error.message);

    expect(String(failed)).toContain('没探通');
    expect(String(failed)).toContain('@dsh-workbench/module-tools');
    expect(String(failed)).not.toContain('还不完整');
    expect(h.selfUpdates).toEqual([]);
  });

  it('★ 这次没探到源上的版本 → 不拿 @latest 硬装，给一句能照做的人话', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmMissing: ['@dsh-workbench/core'],
    });

    const failed = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {}).catch((error: Error) => error.message);

    expect(String(failed)).toContain('没探到');
    expect(h.selfUpdates).toEqual([]);
  });

  it('★ 探到的最新版比已装的还旧（探测没探全）→ 先不更新，不静默降级', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      npmLatest: '0.1.17',
    });

    const failed = await call(h, MODULES_UPDATE_WORKBENCH_TOOL, {}).catch((error: Error) => error.message);

    expect(String(failed)).toContain('比已装的 0.1.18 还旧');
    expect(h.selfUpdates).toEqual([]);
  });

  it('★ 源码目录那份不给升：工具里也要说清"不从源上更新"，而不是装一个源上的版本盖掉它', async () => {
    const h = harness({
      manifests: [],
      bundles: fakeBundles(),
      workbench: (pkg) => ({ pkg, version: '0.1.18', local: true }),
    });

    await expect(call(h, MODULES_UPDATE_WORKBENCH_TOOL, {})).rejects.toThrow(/源码目录/);
  });
});

describe('updateWorkbenchOnce：外面那个进程收到的现场', () => {
  const recorder = (seen: SelfUpdateRequest[]) => (request: SelfUpdateRequest) => {
    seen.push(request);
    return { started: true, paths: { dir: '', planFile: '', marker: '', log: '', versionsDir: '' }, forward: '' };
  };

  it('★ 不是工作台那个包名 → 当场拒（这条路只服务自己那一份）', async () => {
    await expect(updateWorkbenchOnce({ supply: fakeSupplyPort(), asked: 'left-pad' })).rejects.toThrow(/只更新工作台自身/);
  });

  it('★ profile 的 spec 里没写 registry → 拿兜底那个问（问到了就钉住那一版，不是 @latest）', async () => {
    const seen: SelfUpdateRequest[] = [];
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200 }));
    try {
      const outcome = await updateWorkbenchOnce({ supply: fakeSupplyPort(),
        asked: '',
        workbench: (pkg) => ({ pkg, version: '0.1.18' }),
        installed: (pkg) => ({ kind: 'unknown', pkg }),
        seam: fakeSeamOf(
          createFakeShell((call) => {
            if (call.command.includes('dependencies optionalDependencies')) return { stdout: '' };
            if (call.command.includes('dist.tarball')) {
              return { stdout: 'https://r.example/pkg.tgz\n' };
            }
            return call.command.includes('npm view') ? { stdout: '0.1.19\n' } : { stdout: '' };
          }).shell,
        ),
        profileRegistry: async () => 'https://r.example/',
        dshHome: () => '/tmp/dsh-home',
        profileName: () => 'workbench',
        selfUpdate: recorder(seen),
      });

      expect(seen[0]).toMatchObject({ to: '0.1.19', pinned: true });
      expect(outcome.change).toMatchObject({ target: '@dsh-workbench/core@0.1.19' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('★ 连兜底也拿不到 → 不启动自更新，给一句能照做的人话', async () => {
    const seen: SelfUpdateRequest[] = [];
    await expect(
      updateWorkbenchOnce({ supply: fakeSupplyPort(),
        asked: '',
        workbench: (pkg) => ({ pkg, version: '0.1.18' }),
        seam: fakeSeamOf(createFakeShell(() => ({ stdout: '0.1.19\n' })).shell),
        profileRegistry: async () => undefined,
        dshHome: () => '/tmp/dsh-home',
        profileName: () => 'workbench',
        selfUpdate: recorder(seen),
      }),
    ).rejects.toThrow(/没探到源上的版本/);
    expect(seen).toEqual([]);
  });

  it('★ 接到手上的现场：pkg / profile / from / to 一处都不许错', async () => {
    const seen: SelfUpdateRequest[] = [];
    const seam = fakeSeamOf(
      createFakeShell((call) => {
        if (call.command.includes('dependencies optionalDependencies')) return { stdout: '' };
        if (call.command.includes('dist.tarball')) return { stdout: 'https://r.example/pkg.tgz\n' };
        return call.command.includes('npm view') ? { stdout: '0.1.19\n' } : { stdout: '' };
      }).shell,
    );
    const outcome = await updateWorkbenchOnce({ supply: fakeSupplyPort(),
      asked: '',
      workbench: (pkg) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      installed: (pkg) => ({ kind: 'unknown', pkg }),
      seam,
      dshHome: () => '/tmp/dsh-home',
      profileName: () => 'workbench',
      selfUpdate: recorder(seen),
    });

    expect(seen).toEqual([
      {
        dshHome: '/tmp/dsh-home',
        profile: 'workbench',
        pkg: '@dsh-workbench/core',
        from: '0.1.18',
        to: '0.1.19',
        registry: 'https://r.example/',
        pinned: true,
        packages: ['@dsh-workbench/core'],
      },
    ]);
    expect(outcome.change).toMatchObject({
      application: 'restart-required',
      target: '@dsh-workbench/core@0.1.19',
      changed: false,
    });
  });

  it('★ 更新工作台也走有效来源：profile 记下的该包来源盖过 manager 兜底', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-workbench-reg-'));
    const seen: SelfUpdateRequest[] = [];
    try {
      setUserRegistry(dir, '@dsh-workbench/core', 'https://recorded.example/');
      await updateWorkbenchOnce({
        supply: fakeSupplyPort(),
        asked: '',
        workbench: (pkg) => ({ pkg, version: '0.1.18' }),
        installed: (pkg) => ({ kind: 'unknown', pkg }),
        seam: fakeSeamOf(
          createFakeShell((call) => {
            if (call.command.includes('dependencies optionalDependencies')) return { stdout: '' };
            if (call.command.includes('dist.tarball')) {
              return { stdout: 'https://r.example/pkg.tgz\n' };
            }
            return call.command.includes('npm view') ? { stdout: '0.1.19\n' } : { stdout: '' };
          }).shell,
        ),
        profileRegistry: async () => 'https://fallback.example/',
        profileDir: dir,
        dshHome: () => '/tmp/dsh-home',
        profileName: () => 'workbench',
        selfUpdate: recorder(seen),
      });
      expect(seen[0]).toMatchObject({ registry: 'https://recorded.example/' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('★ 补发完整后重试 → force 重新探测，恢复并带上安装集', async () => {
    const seen: SelfUpdateRequest[] = [];
    const dep = '@dsh-workbench/shared';
    let sharedTarballs = 0;
    const seam = fakeSeamOf(
      createFakeShell((call) => {
        if (call.command.includes('dependencies optionalDependencies')) {
          return call.command.includes('@dsh-workbench/core@')
            ? { stdout: JSON.stringify({ [dep]: '0.1.19' }) }
            : { stdout: '' };
        }
        if (call.command.includes('dist.tarball')) {
          if (call.command.includes(dep)) {
            sharedTarballs += 1;
            if (sharedTarballs <= 2) return { exitCode: 1, stdout: '', stderr: 'npm error code E404' };
          }
          return { stdout: 'https://r.example/pkg.tgz\n' };
        }
        return call.command.includes('npm view') ? { stdout: '0.1.19\n' } : { stdout: '' };
      }).shell,
    );
    const base = {
      asked: '',
      workbench: (pkg: string) => ({ pkg, version: '0.1.18', registry: 'https://r.example/' }),
      installed: (pkg: string) => ({ kind: 'unknown' as const, pkg }),
      seam,
      dshHome: () => '/tmp/dsh-home',
      profileName: () => 'workbench',
      selfUpdate: recorder(seen),
      supply: fakeSupplyPort(),
    };

    await expect(updateWorkbenchOnce(base)).rejects.toThrow(/还不完整/);
    expect(seen).toEqual([]);
    const outcome = await updateWorkbenchOnce(base);

    expect(outcome.change).toMatchObject({ target: '@dsh-workbench/core@0.1.19' });
    expect(seen[0]).toMatchObject({ to: '0.1.19', packages: ['@dsh-workbench/core', dep].sort() });
  });
});
