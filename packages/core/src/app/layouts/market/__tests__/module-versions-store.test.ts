import { describe, expect, it, vi } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import type { ModuleVersionsPayload } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { createModuleVersionsStore, type ModuleVersionsStoreDeps } from '../market/module-versions-store';

const versions = (installed: string): ApiResponse<ModuleVersionsPayload> => ({
  ok: true,
  modules: [{ unit: 'm', pkg: '@a/m', installed }],
});

function depsOf(overrides: Partial<ModuleVersionsStoreDeps> = {}): ModuleVersionsStoreDeps {
  return {
    readModuleVersions: vi.fn(async () => versions('0.1.0')),
    readInstalledPlugins: vi.fn(async () => ({ ok: true as const, plugins: [] })),
    readMarketInstalled: vi.fn(async () => ({ ok: true as const, modules: [] })),
    readWorkbenchVersion: vi.fn(async () => ({ ok: true as const, modules: [] })),
    ...overrides,
  };
}

describe('createModuleVersionsStore', () => {
  it('★ 注入 reader：已安装读取落地后把结果发布给订阅者', async () => {
    const deps = depsOf();
    const store = createModuleVersionsStore(deps);
    const seen: number[] = [];
    const stop = store.subscribe(() => seen.push(store.value().read ? 1 : 0));

    await store.reload();

    expect(store.value().modules?.[0]?.installed).toBe('0.1.0');
    expect(store.value().read).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect(deps.readModuleVersions).toHaveBeenCalledWith(false, false);
    stop();
  });

  it('★ 写前发出去的旧读取晚回来不盖掉新读取', async () => {
    let resolveOld!: (value: ApiResponse<ModuleVersionsPayload>) => void;
    const oldRead = new Promise<ApiResponse<ModuleVersionsPayload>>((resolve) => {
      resolveOld = resolve;
    });
    const readModuleVersions = vi
      .fn()
      .mockReturnValueOnce(oldRead)
      .mockResolvedValueOnce(versions('0.1.1'));
    const store = createModuleVersionsStore(depsOf({ readModuleVersions }));

    const before = store.reload({ check: true, force: true, fresh: true });
    store.bumpEpoch();
    const after = store.reload({ check: true, force: true, fresh: true });
    await after;
    resolveOld(versions('0.1.0'));
    await before;

    expect(store.value().modules?.[0]?.installed).toBe('0.1.1');
  });

  it('★ 非 fresh 的同一次读取只发一次请求', async () => {
    const deps = depsOf();
    const store = createModuleVersionsStore(deps);

    const first = store.reload();
    const second = store.reload();
    expect(second).toBe(first);
    await first;

    expect(deps.readModuleVersions).toHaveBeenCalledTimes(1);
  });

  it('★ 工作台检查只读工作台版本，不碰模块', async () => {
    const deps = depsOf({
      readWorkbenchVersion: vi.fn(async () => ({
        ok: true as const,
        modules: [],
        workbench: { pkg: '@dsh-workbench/core', installed: '1.5.6', latest: '1.5.7' },
      })),
    });
    const store = createModuleVersionsStore(deps);

    expect(await store.checkWorkbench(true)).toBe(true);

    expect(deps.readModuleVersions).not.toHaveBeenCalled();
    expect(store.value().workbench?.latest).toBe('1.5.7');
    expect(store.value().workbenchCheck).toMatchObject({ checking: false, failed: false });
  });

  it('★ 每个实例各自持有一份状态', async () => {
    const one = createModuleVersionsStore(depsOf({ readModuleVersions: vi.fn(async () => versions('1.0.0')) }));
    const two = createModuleVersionsStore(depsOf({ readModuleVersions: vi.fn(async () => versions('2.0.0')) }));

    await one.reload();
    await two.reload();

    expect(one.value().modules?.[0]?.installed).toBe('1.0.0');
    expect(two.value().modules?.[0]?.installed).toBe('2.0.0');
  });
});
