import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import type { InstalledPluginsPayload } from '@/shared/api/installed-plugins';
import type { ModuleVersionsPayload } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketInstalledModule } from '@dsh-workbench/shared/contract/protocol/market-index';
import { readInstalledPlugins, readModuleVersions, readWorkbenchVersion } from '@/shared/hooks/data/bundle-queries';
import { readMarketInstalled } from '@/shared/hooks/data/market-queries';
import {
  bumpModuleVersionsEpoch,
  createModuleVersionsRuntime,
  installModuleVersionsRuntime,
  moduleVersionsValue,
  refreshMarketSource,
  runInstalledRead,
  runModuleVersionsRead,
  runWorkbenchVersionCheck,
} from '../market/use-module-versions';
import { workbenchCheckOf } from '../market/workbench-check';

vi.mock('@/shared/hooks/data/bundle-queries', () => ({
  readModuleVersions: vi.fn(),
  readInstalledPlugins: vi.fn(),
  readWorkbenchVersion: vi.fn(),
}));

vi.mock('@/shared/hooks/data/market-queries', () => ({
  readMarketInstalled: vi.fn(),
}));

const marketRowOf = (sourceId: string, version: string): MarketInstalledModule => ({
  pkg: '@a/m',
  unit: 'm',
  version,
  sourceId,
  sourceLabel: sourceId,
  source: {
    type: 'git',
    url: `https://${sourceId}.example/repo.git`,
    commit: 'a'.repeat(40),
    path: 'packages/@a/m',
  },
});

const versions = (installed: string): ApiResponse<ModuleVersionsPayload> => ({
  ok: true,
  modules: [{ unit: 'm', pkg: '@a/m', installed }],
});

const versionsWithLatest = (installed: string, latest: string): ApiResponse<ModuleVersionsPayload> => ({
  ok: true,
  modules: [{ unit: 'm', pkg: '@a/m', installed, latest }],
});

const noPlugins: ApiResponse<InstalledPluginsPayload> = { ok: true, plugins: [] };

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  installModuleVersionsRuntime(createModuleVersionsRuntime());
  vi.mocked(readInstalledPlugins).mockResolvedValue(noPlugins);
  vi.mocked(readInstalledPlugins).mockClear();
  vi.mocked(readMarketInstalled).mockResolvedValue({ ok: true, modules: [] });
  vi.mocked(readMarketInstalled).mockClear();
  vi.mocked(readModuleVersions).mockReset();
  vi.mocked(readWorkbenchVersion).mockReset();
});

describe('工作台单独检查', () => {
  it('★ 只问工作台：不动模块，也不点亮模块那条检查的转圈', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    await runInstalledRead();
    vi.mocked(readModuleVersions).mockClear();
    const read = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readWorkbenchVersion).mockReturnValueOnce(read.promise);

    const run = runWorkbenchVersionCheck(true);
    expect(moduleVersionsValue().workbenchCheck.checking).toBe(true);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().allChecking).toBe(false);

    read.resolve({
      ok: true,
      modules: [],
      workbench: { pkg: '@dsh-workbench/core', installed: '1.5.6', latest: '1.5.7' },
    });
    expect(await run).toBe(true);

    expect(readWorkbenchVersion).toHaveBeenCalledWith(true);
    expect(readModuleVersions).not.toHaveBeenCalled();
    expect(moduleVersionsValue().workbench?.latest).toBe('1.5.7');
    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.1.0');
    expect(moduleVersionsValue().workbenchCheck).toMatchObject({ checking: false, failed: false });
  });

  it('★ 问完发现就是最新 → 返回 false，让面板提示已是最新版', async () => {
    vi.mocked(readWorkbenchVersion).mockResolvedValueOnce({
      ok: true,
      modules: [],
      workbench: { pkg: '@dsh-workbench/core', installed: '1.5.7', latest: '1.5.7' },
    });

    expect(await runWorkbenchVersionCheck(true)).toBe(false);
    expect(moduleVersionsValue().workbenchCheck).toMatchObject({ checking: false, failed: false });
  });

  it('★ 失败只落在工作台那颗钮上，不把整页的版本读标成失败', async () => {
    vi.mocked(readWorkbenchVersion).mockResolvedValueOnce({
      ok: false,
      error: { code: 'read', message: '工作台版本没问出来' },
    });

    expect(await runWorkbenchVersionCheck(true)).toBeNull();

    expect(moduleVersionsValue().workbenchCheck).toMatchObject({ checking: false, failed: true });
    expect(moduleVersionsValue().readFailure).toBeNull();
  });

  it('★ 旧的工作台读晚回来不许盖掉新的', async () => {
    const oldRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    const newRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readWorkbenchVersion)
      .mockReturnValueOnce(oldRead.promise)
      .mockReturnValueOnce(newRead.promise);

    const before = runWorkbenchVersionCheck(true);
    const after = runWorkbenchVersionCheck(true);
    newRead.resolve({
      ok: true,
      modules: [],
      workbench: { pkg: '@dsh-workbench/core', installed: '1.5.6', latest: '1.5.8' },
    });
    await after;
    oldRead.resolve({
      ok: true,
      modules: [],
      workbench: { pkg: '@dsh-workbench/core', installed: '1.5.6', latest: '1.5.7' },
    });
    await before;

    expect(moduleVersionsValue().workbench?.latest).toBe('1.5.8');
  });
});

describe('工作台那颗「检查更新」只跟页头全部检查共用时间', () => {
  it('★ 页头检查全部在飞时，工作台的钮也算在检查中；已装区单独查模块或只查插件不算', () => {
    const base = moduleVersionsValue();
    const allChecking = { ...base, allChecking: true };
    const modulesChecking = { ...base, modulesCheck: { checking: true, failed: false, checkedAt: null } };
    const pluginsChecking = { ...base, pluginsCheck: { checking: true, failed: false, checkedAt: null } };
    const workbenchChecking = { ...base, workbenchCheck: { checking: true, failed: false, checkedAt: null } };

    expect(workbenchCheckOf(allChecking).checking).toBe(true);
    expect(workbenchCheckOf(modulesChecking).checking).toBe(false);
    expect(workbenchCheckOf(pluginsChecking).checking).toBe(false);
    expect(workbenchCheckOf(workbenchChecking).checking).toBe(true);
  });
});

describe('版本读数在写完之后不许被旧的在飞读取盖回去', () => {
  it('★ 写前发出去的读取（改之前那一份）晚回来也不许发布', async () => {
    const oldRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    const newRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions)
      .mockReturnValueOnce(oldRead.promise)
      .mockReturnValueOnce(newRead.promise);

    const before = runModuleVersionsRead(false);
    bumpModuleVersionsEpoch();
    const after = runModuleVersionsRead(true, true);

    newRead.resolve(versions('0.1.1'));
    await after;
    oldRead.resolve(versions('0.1.0'));
    await before;

    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.1.1');
  });

  it('★ fresh 不搭旧一次强读的车（哪怕它也是 force）', async () => {
    const oldRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    const newRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions)
      .mockReturnValueOnce(oldRead.promise)
      .mockReturnValueOnce(newRead.promise);

    const before = runModuleVersionsRead(true);
    bumpModuleVersionsEpoch();
    const after = runModuleVersionsRead(true, true);

    newRead.resolve(versions('0.2.0'));
    await after;
    oldRead.resolve(versions('0.1.0'));
    await before;

    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.2.0');
  });
});

describe('读取失败', () => {
  it('回 ok:false 时落 readFailure，不落成空态', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce({
      ok: false,
      error: { code: 'read', message: '安装清单没读出来' },
    });

    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBe('安装清单没读出来');
    expect(moduleVersionsValue().read).toBe(true);
  });

  it('本机清单读失败时保留版本与工作台，只标记 readFailure', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce({
      ok: true,
      modules: [],
      workbench: { pkg: '@dsh-workbench/core', installed: '1.5.6' },
    });
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: false,
      error: { code: 'read', message: '安装清单没读出来' },
    });

    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBe('安装清单没读出来');
    expect(moduleVersionsValue().workbench?.installed).toBe('1.5.6');
    expect(moduleVersionsValue().read).toBe(true);
  });
});

describe('★ 检查更新的转圈要罩到读数落地', () => {
  it('起读就亮，落地才灭', async () => {
    const read = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(read.promise);

    const run = runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().allChecking).toBe(true);

    read.resolve(versions('0.1.1'));
    await run;

    expect(moduleVersionsValue().allChecking).toBe(false);
    expect(moduleVersionsValue().read).toBe(true);
  });

  it('★ 被新读数盖掉的旧读数落地，不许熄灭新读数的转圈', async () => {
    const oldRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    const newRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions)
      .mockReturnValueOnce(oldRead.promise)
      .mockReturnValueOnce(newRead.promise);

    const before = runModuleVersionsRead(true, true);
    bumpModuleVersionsEpoch();
    const after = runModuleVersionsRead(true, true);

    oldRead.resolve(versions('0.1.0'));
    await before;
    expect(moduleVersionsValue().allChecking).toBe(true);

    newRead.resolve(versions('0.2.0'));
    await after;
    expect(moduleVersionsValue().allChecking).toBe(false);
  });

  it('同一次读数被两处要（非 fresh 去重）→ 只亮一次、也只灭一次', async () => {
    const read = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(read.promise);

    const first = runModuleVersionsRead(false);
    const second = runModuleVersionsRead(false);
    expect(second).toBe(first);
    expect(moduleVersionsValue().allChecking).toBe(true);

    read.resolve(versions('0.1.1'));
    await first;

    expect(moduleVersionsValue().allChecking).toBe(false);
  });

  it('★ 结果被丢掉（写完之后 epoch 变了）也得把那颗 ⟳ 放下来，不许自锁', async () => {
    const read = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(read.promise);

    const run = runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(true);

    bumpModuleVersionsEpoch();
    read.resolve(versions('0.1.0'));
    await run;

    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().pluginsCheck.checking).toBe(false);
    expect(moduleVersionsValue().allChecking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.failed).toBe(false);
  });

  it('★ 写完之后紧跟的那趟已安装读（它不点灯、却会推计数器）也不许把灯锁住', async () => {
    const check = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(check.promise);

    const before = runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(true);

    bumpModuleVersionsEpoch();
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    const after = runInstalledRead();

    check.resolve(versions('0.1.1'));
    await before;
    await after;

    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().pluginsCheck.checking).toBe(false);
    expect(moduleVersionsValue().allChecking).toBe(false);
  });

  it('★ 被后来的检查盖掉的那一次落地，不许熄灭后来那盏灯', async () => {
    const oldRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    const newRead = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions)
      .mockReturnValueOnce(oldRead.promise)
      .mockReturnValueOnce(newRead.promise);

    const before = runModuleVersionsRead(false);
    const after = runModuleVersionsRead(true, true);

    oldRead.resolve(versions('0.1.0'));
    await before;
    expect(moduleVersionsValue().modulesCheck.checking).toBe(true);

    newRead.resolve(versions('0.1.1'));
    await after;
    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
  });

  it('★ 取数整个抛了也得放下那颗 ⟳，并记成「没查到」', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
    await runModuleVersionsRead(true, true);
    const at = moduleVersionsValue().modulesCheck.checkedAt;
    expect(at).not.toBeNull();

    vi.mocked(readModuleVersions).mockRejectedValueOnce(new Error('offline'));
    await runModuleVersionsRead(true, true);

    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.failed).toBe(true);
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBe(at);
    expect(moduleVersionsValue().allChecking).toBe(false);
  });
});

describe('最近检查：只有读成功才记时间', () => {
  it('★ 读成功 → 记下这次时间，失败态清掉', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce({
      ok: false,
      error: { code: 'net', message: '没连上' },
    });
    await runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().modulesCheck.failed).toBe(true);
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBeNull();

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
    await runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().modulesCheck.failed).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checkedAt).not.toBeNull();
  });

  it('★ 读失败 → 上一次的版本和检查时间都留着，不假装刚查过', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    await runModuleVersionsRead(true, true);
    const checkedAt = moduleVersionsValue().modulesCheck.checkedAt;
    expect(checkedAt).not.toBeNull();

    vi.mocked(readModuleVersions).mockResolvedValueOnce({
      ok: false,
      error: { code: 'net', message: '没连上' },
    });
    await runModuleVersionsRead(true, true);

    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.1.0');
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBe(checkedAt);
    expect(moduleVersionsValue().modulesCheck.failed).toBe(true);
  });
});

describe('分区检查：页头查全部，两段各查各的', () => {
  it('★ 只查模块 → 不碰插件，也不点亮页头那颗全局 ⟳', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
    const run = runModuleVersionsRead(true, true, 'modules');

    expect(moduleVersionsValue().allChecking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(true);
    expect(moduleVersionsValue().pluginsCheck.checking).toBe(false);

    await run;

    expect(readInstalledPlugins).not.toHaveBeenCalled();
    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checkedAt).not.toBeNull();
    expect(moduleVersionsValue().pluginsCheck.checkedAt).toBeNull();
  });

  it('★ 只查插件 → 模块的版本与「最近检查」一个都不动', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
    await runModuleVersionsRead(true, true, 'modules');
    const at = moduleVersionsValue().modulesCheck.checkedAt;

    vi.mocked(readInstalledPlugins).mockResolvedValueOnce({ ok: true, plugins: [{ pkg: '@a/p' }] });
    await runModuleVersionsRead(true, true, 'plugins');

    expect(readModuleVersions).toHaveBeenCalledTimes(1);
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBe(at);
    expect(moduleVersionsValue().plugins?.[0]?.pkg).toBe('@a/p');
    expect(moduleVersionsValue().allChecking).toBe(false);
  });

  it('★ 全局检查把两段一起点亮、一起熄灭', async () => {
    const read = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(read.promise);
    const run = runModuleVersionsRead(true, true);

    expect(moduleVersionsValue().allChecking).toBe(true);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(true);
    expect(moduleVersionsValue().pluginsCheck.checking).toBe(true);

    read.resolve(versions('0.1.1'));
    await run;

    expect(moduleVersionsValue().allChecking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().pluginsCheck.checking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checkedAt).not.toBeNull();
    expect(moduleVersionsValue().pluginsCheck.checkedAt).not.toBeNull();
  });

  it('★ 分区检查失败只记在自己那一段上', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce({
      ok: false,
      error: { code: 'net', message: '没连上' },
    });
    await runModuleVersionsRead(true, true, 'modules');

    expect(moduleVersionsValue().modulesCheck.failed).toBe(true);
    expect(moduleVersionsValue().pluginsCheck.failed).toBe(false);
  });
});

describe('首屏那一趟（已安装）与「检测更新」那一趟是两趟', () => {
  it('★ 已安装那一趟不问源（check=0），落地就把骨架收起来：不转圈、不写「最近检查」', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));

    const run = runInstalledRead();
    expect(moduleVersionsValue().read).toBe(false);
    expect(moduleVersionsValue().allChecking).toBe(false);

    await run;

    expect(readModuleVersions).toHaveBeenCalledWith(false, false);
    expect(readInstalledPlugins).toHaveBeenCalledWith(false, false);
    expect(moduleVersionsValue().read).toBe(true);
    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.1.1');
    expect(moduleVersionsValue().allChecking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBeNull();
  });

  it('★ 检测更新那一趟才问源、才转圈、才写「最近检查」', async () => {
    const read = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(read.promise);

    const run = runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().allChecking).toBe(true);

    read.resolve(versionsWithLatest('0.1.1', '0.1.2'));
    await run;

    expect(readModuleVersions).toHaveBeenCalledWith(true, true);
    expect(moduleVersionsValue().modules?.[0]?.latest).toBe('0.1.2');
    expect(moduleVersionsValue().modulesCheck.checkedAt).not.toBeNull();
  });

  it('★ 进页面两趟同时起飞时，已安装那一趟先落地就要把骨架收起来（不许被后起的检测挤掉）', async () => {
    const data = deferred<ApiResponse<ModuleVersionsPayload>>();
    const check = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(data.promise).mockReturnValueOnce(check.promise);

    const first = runInstalledRead();
    const second = runModuleVersionsRead(true, true);

    data.resolve(versions('0.1.1'));
    await first;
    expect(moduleVersionsValue().read).toBe(true);
    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.1.1');
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBeNull();

    check.resolve(versionsWithLatest('0.1.1', '0.1.2'));
    await second;
    expect(moduleVersionsValue().modules?.[0]?.latest).toBe('0.1.2');
    expect(moduleVersionsValue().modulesCheck.checkedAt).not.toBeNull();
  });

  it('★ 已安装那一趟不许把上一次检测到的「有新版本」擦掉，也不动那个时刻', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versionsWithLatest('0.1.1', '0.1.2'));
    await runModuleVersionsRead(true, true);
    const at = moduleVersionsValue().modulesCheck.checkedAt;

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
    await runInstalledRead();

    expect(moduleVersionsValue().modules?.[0]).toMatchObject({ installed: '0.1.1', latest: '0.1.2' });
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBe(at);
  });
});

describe('换过版本之后，上一趟记住的「最新」不许继续挂在新版本上', () => {
  it('★ 插件从 1.0.15 装到 1.0.17：上一趟的 latest 1.0.16 不许搬过来（那会亮一颗假的「有新版本」）', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readInstalledPlugins).mockResolvedValueOnce({
      ok: true,
      plugins: [{ pkg: 'opencli-plugin-grafana', installed: '1.0.15', latest: '1.0.16' }],
    });
    await runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().plugins?.[0]?.latest).toBe('1.0.16');

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readInstalledPlugins).mockResolvedValueOnce({
      ok: true,
      plugins: [{ pkg: 'opencli-plugin-grafana', installed: '1.0.17' }],
    });
    await runInstalledRead();

    expect(moduleVersionsValue().plugins?.[0]?.installed).toBe('1.0.17');
    expect(moduleVersionsValue().plugins?.[0]).not.toHaveProperty('latest');
  });

  it('★ 模块装到 0.1.3：上一趟的 latest 0.1.2 不许搬过来', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versionsWithLatest('0.1.1', '0.1.2'));
    await runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().modules?.[0]?.latest).toBe('0.1.2');

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.3'));
    await runInstalledRead();

    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.1.3');
    expect(moduleVersionsValue().modules?.[0]).not.toHaveProperty('latest');
  });
});

describe('更新挂起期间每 800ms 一趟的落地轮询（只读已安装）', () => {
  it('★ 它照样把新版本换上，但不点亮「正在检查…」，也不把「最近检查」推成「刚刚」', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
    await runModuleVersionsRead(true, true);
    const at = moduleVersionsValue().modulesCheck.checkedAt;
    const pluginsAt = moduleVersionsValue().pluginsCheck.checkedAt;
    expect(at).not.toBeNull();

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.2'));
    const poll = runInstalledRead();
    expect(moduleVersionsValue().allChecking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);

    await poll;

    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('0.1.2');
    expect(moduleVersionsValue().modulesCheck.checking).toBe(false);
    expect(moduleVersionsValue().modulesCheck.checkedAt).toBe(at);
    expect(moduleVersionsValue().pluginsCheck.checkedAt).toBe(pluginsAt);
  });

  it('★ 连着一串轮询也不许把「正在检查…」和「最近检查：刚刚」来回拨', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
    await runModuleVersionsRead(true, true);
    const at = moduleVersionsValue().modulesCheck.checkedAt;

    const seen: string[] = [];
    for (let tick = 0; tick < 4; tick += 1) {
      vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.1'));
      const poll = runInstalledRead();
      seen.push(moduleVersionsValue().modulesCheck.checking ? 'checking' : 'quiet');
      await poll;
      seen.push(moduleVersionsValue().modulesCheck.checkedAt === at ? 'quiet' : 'checking');
    }

    expect(seen).toEqual(['quiet', 'quiet', 'quiet', 'quiet', 'quiet', 'quiet', 'quiet', 'quiet']);
  });
});

describe('读失败时的陈旧标记', () => {
  it('★ 手里有旧清单：失败只标可能过期，旧数据留着', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    await runModuleVersionsRead(true, false, 'modules');
    expect(moduleVersionsValue().modules?.[0]?.installed).toBe('1.0.0');

    vi.mocked(readModuleVersions).mockResolvedValueOnce({ ok: false, error: { code: 'read-failed', message: '读不了' } });
    await runModuleVersionsRead(true, false, 'modules');

    const state = moduleVersionsValue();
    expect(state.stale).toBe(true);
    expect(state.modules?.[0]?.installed).toBe('1.0.0');
  });

  it('★ 再读成功就把标记摘掉', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce({ ok: false, error: { code: 'read-failed', message: '读不了' } });
    await runModuleVersionsRead(true, false, 'modules');
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('2.0.0'));
    await runModuleVersionsRead(true, false, 'modules');

    expect(moduleVersionsValue().stale).toBe(false);
  });
});

describe('读失败要分清是版本那一趟还是市场源那一趟', () => {
  it('★ 版本读回 ok:false：来源记成版本，不背「安装清单读失败」的锅', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce({
      ok: false,
      error: { code: 'read', message: '版本没读出来' },
    });

    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBe('版本没读出来');
    expect(moduleVersionsValue().readFailureSource).toBe('versions');
  });

  it('★ 版本读整个抛了：来源也记成版本', async () => {
    vi.mocked(readModuleVersions).mockRejectedValueOnce(new Error('offline'));

    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBe('offline');
    expect(moduleVersionsValue().readFailureSource).toBe('versions');
  });

  it('★ 市场源读回 ok:false：来源记成市场源', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: false,
      error: { code: 'net', message: '市场源没读出来' },
    });

    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBe('市场源没读出来');
    expect(moduleVersionsValue().readFailureSource).toBe('market');
  });

  it('★ 市场源整个抛了：来源记成市场源', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readMarketInstalled).mockRejectedValueOnce(new Error('市场源连不上'));

    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBe('市场源连不上');
    expect(moduleVersionsValue().readFailureSource).toBe('market');
  });

  it('★ 检查那一趟的版本失败也带来源', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce({
      ok: false,
      error: { code: 'net', message: '没连上' },
    });

    await runModuleVersionsRead(true, true, 'modules');

    expect(moduleVersionsValue().readFailure).toBe('没连上');
    expect(moduleVersionsValue().readFailureSource).toBe('versions');
  });

  it('★ 重试成功就把来源清干净', async () => {
    vi.mocked(readModuleVersions).mockRejectedValueOnce(new Error('offline'));
    await runInstalledRead();
    expect(moduleVersionsValue().readFailureSource).toBe('versions');

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBeNull();
    expect(moduleVersionsValue().readFailureSource).toBeNull();
  });

  it('★ 市场源恢复之后来源也清干净', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: false,
      error: { code: 'net', message: '市场源没读出来' },
    });
    await runInstalledRead();
    expect(moduleVersionsValue().readFailureSource).toBe('market');

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBeNull();
    expect(moduleVersionsValue().readFailureSource).toBeNull();
  });

  it('★ 一开始就没失败：来源是 null，不冒充任何一路', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));

    await runInstalledRead();

    expect(moduleVersionsValue().readFailure).toBeNull();
    expect(moduleVersionsValue().readFailureSource).toBeNull();
  });
});

describe('已装插件读失败不许静默消失', () => {
  it('★ 插件读整个抛了：plugins 保持 null、记 pluginsFailure，不冒充清单失败', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readInstalledPlugins).mockRejectedValueOnce(new Error('插件读挂了'));

    await runInstalledRead();

    expect(moduleVersionsValue().plugins).toBeNull();
    expect(moduleVersionsValue().pluginsFailure).toBe('插件读挂了');
    expect(moduleVersionsValue().readFailure).toBeNull();
    expect(moduleVersionsValue().readFailureSource).toBeNull();
  });

  it('★ 插件读回 ok:false：同样记 pluginsFailure，不当成没装插件', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readInstalledPlugins).mockResolvedValueOnce({
      ok: false,
      error: { code: 'http', message: '宿主返回 HTTP 503' },
    });

    await runInstalledRead();

    expect(moduleVersionsValue().plugins).toBeNull();
    expect(moduleVersionsValue().pluginsFailure).toBe('宿主返回 HTTP 503');
  });

  it('★ 失败后再读成功就把 pluginsFailure 清掉并换上插件', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readInstalledPlugins).mockRejectedValueOnce(new Error('插件读挂了'));
    await runInstalledRead();
    expect(moduleVersionsValue().pluginsFailure).toBe('插件读挂了');

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readInstalledPlugins).mockResolvedValueOnce({
      ok: true,
      plugins: [{ pkg: '@a/p' }],
    });
    await runInstalledRead();

    expect(moduleVersionsValue().pluginsFailure).toBeNull();
    expect(moduleVersionsValue().plugins?.[0]?.pkg).toBe('@a/p');
  });

  it('★ check 路径插件失败：照旧只落 pluginsCheck，不动 pluginsFailure', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readInstalledPlugins).mockRejectedValueOnce(new Error('插件读挂了'));
    await runInstalledRead();
    expect(moduleVersionsValue().pluginsFailure).toBe('插件读挂了');

    vi.mocked(readInstalledPlugins).mockRejectedValueOnce(new Error('还是挂'));
    await runModuleVersionsRead(true, true, 'plugins');

    expect(moduleVersionsValue().pluginsCheck.failed).toBe(true);
    expect(moduleVersionsValue().pluginsFailure).toBe('插件读挂了');
  });
});

describe('市场源拉不下来', () => {
  it('★ 检查时把市场源的问题带进状态，下一次干净的检查再清掉', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [],
      problem: { kind: 'git-network', detail: 'ssh: connect to host timed out' },
    });
    await runModuleVersionsRead(true, true);

    expect(moduleVersionsValue().marketProblem?.kind).toBe('git-network');

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    await runModuleVersionsRead(true, true);

    expect(moduleVersionsValue().marketProblem).toBeNull();
  });

  it('只读本机（check=false）不动上一次的市场源结论', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [],
      problem: { kind: 'git-missing', detail: '没有 git' },
    });
    await runModuleVersionsRead(true, true);

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('1.0.0'));
    await runInstalledRead();

    expect(moduleVersionsValue().marketProblem?.kind).toBe('git-missing');
  });
});

describe('切换当前模块来源：清掉旧结论并按新模块来源重算', () => {
  it('★ 切换模块来源时先同步作废旧结论，再用新模块来源结论替换并按 TTL 检查它', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [marketRowOf('s1', '0.1.2')],
    });
    await runInstalledRead();
    expect(moduleVersionsValue().modules?.[0]).toMatchObject({ latest: '0.1.2', market: { sourceId: 's1' } });

    const reading = deferred<ApiResponse<ModuleVersionsPayload>>();
    vi.mocked(readModuleVersions).mockReturnValueOnce(reading.promise);
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [marketRowOf('s2', '0.1.3')],
    });
    const run = refreshMarketSource();

    expect(moduleVersionsValue().modules?.[0]?.latest).toBeUndefined();
    expect(moduleVersionsValue().modules?.[0]?.market).toBeUndefined();
    expect(readMarketInstalled).toHaveBeenLastCalledWith({ check: true, force: false });
    expect(readModuleVersions).toHaveBeenLastCalledWith(false, false);
    reading.resolve(versions('0.1.0'));
    await run;

    expect(moduleVersionsValue().modules?.[0]).toMatchObject({ latest: '0.1.3', market: { sourceId: 's2' } });
  });

  it('★ 新模块来源没有更新时旧模块来源的更新结论不残留', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [marketRowOf('s1', '0.1.2')],
    });
    await runInstalledRead();

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({ ok: true, modules: [] });
    await refreshMarketSource();

    const module = moduleVersionsValue().modules?.[0];
    expect(module?.installed).toBe('0.1.0');
    expect(module).not.toHaveProperty('latest');
    expect(module).not.toHaveProperty('market');
  });

  it('★ 新模块来源读取失败时旧模块来源结论仍清空，只留新模块来源的问题', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [marketRowOf('s1', '0.1.2')],
    });
    await runInstalledRead();

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: false,
      error: { code: 'net', message: '新模块来源连不上' },
    });
    await refreshMarketSource();

    const module = moduleVersionsValue().modules?.[0];
    expect(module).not.toHaveProperty('latest');
    expect(module).not.toHaveProperty('market');
    expect(moduleVersionsValue().readFailureSource).toBe('market');
    expect(moduleVersionsValue().readFailure).toBe('新模块来源连不上');
  });

  it('★ 切换模块来源时旧模块来源的问题清掉，新模块来源的索引问题只留新模块来源的', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [marketRowOf('s1', '0.1.2')],
      problem: { kind: 'git-network', detail: '旧模块来源连不上' },
    });
    await runModuleVersionsRead(true, true);
    expect(moduleVersionsValue().modules?.[0]?.latest).toBe('0.1.2');
    expect(moduleVersionsValue().marketProblem?.kind).toBe('git-network');

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [],
      problem: { kind: 'git-missing', detail: '新模块来源缺索引' },
    });
    await refreshMarketSource();

    expect(moduleVersionsValue().modules?.[0]?.latest).toBeUndefined();
    expect(moduleVersionsValue().marketProblem).toEqual({
      kind: 'git-missing',
      detail: '新模块来源缺索引',
    });
  });

  it('★ 删除当前模块来源清空后，旧更新结论和旧模块来源问题都不残留', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [marketRowOf('s1', '0.1.2')],
      problem: { kind: 'git-network', detail: '旧模块来源连不上' },
    });
    await runModuleVersionsRead(true, true);

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({ ok: true, modules: [] });
    await refreshMarketSource();

    const module = moduleVersionsValue().modules?.[0];
    expect(module).not.toHaveProperty('latest');
    expect(module).not.toHaveProperty('market');
    expect(moduleVersionsValue().marketProblem).toBeNull();
  });

  it('★ 当前模块来源读取失败时保留它自己的上次结论', async () => {
    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockResolvedValueOnce({
      ok: true,
      modules: [marketRowOf('s1', '0.1.2')],
    });
    await runInstalledRead();
    expect(moduleVersionsValue().modules?.[0]).toMatchObject({ latest: '0.1.2', market: { sourceId: 's1' } });

    vi.mocked(readModuleVersions).mockResolvedValueOnce(versions('0.1.0'));
    vi.mocked(readMarketInstalled).mockRejectedValueOnce(new Error('源连不上'));
    await runInstalledRead();

    expect(moduleVersionsValue().modules?.[0]).toMatchObject({ latest: '0.1.2', market: { sourceId: 's1' } });
    expect(moduleVersionsValue().readFailureSource).toBe('market');
    expect(moduleVersionsValue().readFailure).toBe('源连不上');
  });
});
