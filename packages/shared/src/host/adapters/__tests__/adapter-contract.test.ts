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

  it('模块文本方法补全后，空串会被点出来且原有文案不变', () => {
    const base = fakeAdapterSet();
    const gaps = adapterContractGaps(
      fakeAdapterSet({
        modules: {
          ...base.modules,
          pluginPackagePrefix: () => '',
          pluginManifestFile: () => '',
          cliCatalogPath: () => '',
          runtimeInstallCommand: () => '',
        },
      }),
      ctx,
    );
    expect(gaps).toEqual([
      'modules.runtimeInstallCommand() 给了但不是非空字符串',
      'modules.cliCatalogPath() 给了但不是非空字符串（cliCatalogPath）',
      'modules.pluginPackagePrefix() 给了但不是非空字符串（pluginPackagePrefix）',
      'modules.pluginManifestFile() 给了但不是非空字符串（pluginManifestFile）',
    ]);
  });
});
