import { describe, expect, it } from 'vitest';
import { adapterContractGaps } from '../adapter-contract.js';
import { fakeAdapterSet } from '../../../testing/fake-adapter-set.js';

const ctx = { get: () => undefined } as never;

describe('适配器契约从形状事实派生', () => {
  it('合法集合（假集合）仍不过报', () => {
    expect(adapterContractGaps(fakeAdapterSet(), ctx)).toEqual([]);
  });

  it('缺 data.submitPlan 仍由成员校验点名', () => {
    const base = fakeAdapterSet();
    const data = { ...base.data, submitPlan: undefined };
    const gaps = adapterContractGaps(fakeAdapterSet({ data: data as unknown as typeof base.data }), ctx);
    expect(gaps).toEqual(['成员不全：契约 少了 data.submitPlan（适配器集合要补写计划 data.submitPlan）']);
  });

  it('能力位为真却缺对应端口会点名；能力位为假却塞空桩也会点名', () => {
    const full = fakeAdapterSet();
    const { probe: _probe, plugins: _plugins, ...coreOnly } = full;
    expect(adapterContractGaps(coreOnly, ctx)).toEqual([
      'runtime.capabilities().console 为真，但没给 probe 端口',
      'runtime.capabilities().pluginMarket 为真，但没给 plugins 端口',
    ]);
    const stubbed = adapterContractGaps(
      fakeAdapterSet({ runtime: { capabilities: () => ({ console: false, pluginMarket: false, browserBridge: false }) } }),
      ctx,
    );
    expect(stubbed).toEqual([
      'runtime.capabilities().console 为假，不该给 probe 端口（空桩不算声明）',
      'runtime.capabilities().pluginMarket 为假，不该给 plugins 端口（空桩不算声明）',
    ]);
  });

  it('模块文本方法补全后，空串会被点出来且原有文案不变', () => {
    const base = fakeAdapterSet();
    const gaps = adapterContractGaps(
      fakeAdapterSet({
        supply: {
          modules: {
            ...base.supply.modules,
            pluginPackagePrefix: () => '',
            pluginManifestFile: () => '',
            cliCatalogPath: () => '',
            runtimeInstallCommand: () => '',
          },
        },
      }),
      ctx,
    );
    expect(gaps).toEqual([
      'supply.modules.runtimeInstallCommand() 给了但不是非空字符串',
      'supply.modules.cliCatalogPath() 给了但不是非空字符串（cliCatalogPath）',
      'supply.modules.pluginPackagePrefix() 给了但不是非空字符串（pluginPackagePrefix）',
      'supply.modules.pluginManifestFile() 给了但不是非空字符串（pluginManifestFile）',
    ]);
  });
});
