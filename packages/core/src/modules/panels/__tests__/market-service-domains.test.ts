import { describe, expect, it, vi } from 'vitest';
import { unitTitleKey } from '@dsh-workbench/shared';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { BundleManager } from '@dsh-workbench/shared/host-internal/adapters';
import { fakeSupplyPort } from '@dsh-workbench/shared/testing';
import { createMarketBundles } from '../model/market-transaction/market-service-bundles';
import { createMarketCore } from '../model/market-transaction/market-service-core';
import type { MarketServiceOptions } from '../model/market-transaction/market-service-core';
import { createMarketPlugins } from '../model/market-transaction/market-service-domains';
import { createMarketUnits } from '../model/market-transaction/market-service-domains';
import { createMarketWorkbench } from '../model/market-transaction/market-service-domains';

const panels = { id: 'panels', titleKey: unitTitleKey('panels'), card: null, tools: [], host: { inject: [] } };

function coreOf(over: Partial<MarketServiceOptions> = {}) {
  return createMarketCore({
    supply: fakeSupplyPort(),
    command: 'opencli',
    manifests: [panels],
    readPrereleaseChannels: () => [],
    ...over,
  });
}

describe('市场服务域工厂：每域只用自己声明的窄依赖', () => {
  it('单元域：目录走核心，uninstall 交给注入的 removeBundle 并标记 released', async () => {
    const moduleRow = { pkg: 'wb-panels', unit: 'panels', version: '1.0.0' };
    const removed: BundleChange = { application: 'applied', stage: 'remove', changed: true, target: 'wb-panels' };
    const removeBundle = vi.fn(async (): Promise<{ change: BundleChange; keptFor: readonly string[] }> => ({
      change: removed,
      keptFor: ['other-unit'],
    }));
    const core = coreOf({ modules: () => [moduleRow] });
    const units = createMarketUnits(core, {
      modules: () => [moduleRow],
      onUninstalled: undefined,
      isReleased: undefined,
      installRelease: undefined,
      logger: undefined,
      removeBundle,
      sweepPlugins: vi.fn(async () => []),
    });
    expect((await units.list()).modules.map((entry) => entry.unit)).toEqual(['panels']);
    const outcome = await units.uninstall('panels');
    expect(removeBundle).toHaveBeenCalledWith('wb-panels', undefined);
    expect(outcome.entry.capability.released).toBe(true);
    expect(outcome.keptFor).toEqual(['other-unit']);
  });

  it('bundle 域：没有进行中的请求时 cancelInstall 落到管理器', async () => {
    const cancel = vi.fn(async (): Promise<null> => null);
    const manager = { cancel } as unknown as BundleManager;
    const core = coreOf({ bundles: manager });
    const bundles = createMarketBundles(core, {
      modules: undefined,
      installed: undefined,
      seam: undefined,
      registries: undefined,
      profileDir: null,
      reconcile: undefined,
      dshHome: undefined,
      profileName: undefined,
      readPrereleaseChannels: () => [],
      onInstalled: undefined,
      onUninstalled: undefined,
      logger: undefined,
      ledger: undefined,
      updateUnit: vi.fn(async () => {
        throw new Error('不该走到这里');
      }),
      sweepPlugins: vi.fn(async () => []),
    });
    expect(await bundles.cancelInstall('req-1')).toBeNull();
    expect(cancel).toHaveBeenCalledWith('req-1');
  });

  it('工作台域：只交工作台依赖也能建，缺 home / profile 时给出原来的错误', async () => {
    const core = coreOf();
    const workbench = createMarketWorkbench(core, {
      profileDir: null,
      installAnchor: null,
      workbench: undefined,
      seam: undefined,
      installed: undefined,
      dshHome: undefined,
      profileName: undefined,
      bundles: undefined,
      selfUpdate: undefined,
      readPrereleaseChannels: () => [],
      runMigration: undefined,
      logger: undefined,
    });
    await expect(workbench.migrateWorkbench()).rejects.toThrow('读不到 DSH_HOME 或工作台配置名称');
  });

  it('插件域：没有插件记录时 updatePlugin 直接拒绝', async () => {
    const core = coreOf();
    const plugins = createMarketPlugins(core, {
      ledger: undefined,
      seam: undefined,
      references: undefined,
      readPrereleaseChannels: () => [],
      profileDir: null,
      logger: undefined,
      isReleased: undefined,
    });
    await expect(plugins.updatePlugin('demo-plugin')).rejects.toThrow('没有插件记录');
    expect(typeof plugins.sweep).toBe('function');
  });

  it('核心：目录与 requireKnown 由核心自己给出', () => {
    const core = coreOf();
    expect(core.catalog().map((manifest) => manifest.id)).toEqual(['panels']);
    expect(core.requireKnown('panels')?.id).toBe('panels');
    expect(() => core.requireKnown('missing')).toThrow('市场里没有这个模块');
  });
});
