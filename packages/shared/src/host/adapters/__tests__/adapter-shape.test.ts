import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ADAPTER_CAPABILITY_KEYS,
  ADAPTER_IDENTITY_TEXT_FIELDS,
  ADAPTER_MEMBERS,
  ADAPTER_METHODS,
  CORE_METHODS,
  MODULE_TEXT_METHODS,
  PROFILE_TERM_KEYS,
  REQUIRED_ADAPTER_MEMBERS,
  RUNTIME_STATUS_SOURCES,
  type AdapterMethodTableValid,
} from '../adapter-shape.js';

describe('适配器形状事实', () => {
  it('成员名、必填成员与身份字段只有一份清单', () => {
    expect(ADAPTER_MEMBERS).toEqual([
      'data', 'libs', 'git', 'commands', 'browserBridge', 'supply', 'profile', 'probe',
      'modules', 'runtime', 'plugins', 'actions',
    ]);
    expect(REQUIRED_ADAPTER_MEMBERS).toEqual([
      'data', 'supply', 'profile', 'probe', 'modules', 'runtime', 'plugins', 'actions',
    ]);
    expect(ADAPTER_IDENTITY_TEXT_FIELDS).toEqual(['id', 'version']);
  });

  it('方法表覆盖每个端口的必填方法，data 含 submitPlan', () => {
    expect(ADAPTER_METHODS.data).toEqual(['read', 'request', 'requestMany', 'submit', 'plan', 'submitPlan']);
    expect(ADAPTER_METHODS.supply).toContain('splitNpmSpec');
    expect(ADAPTER_METHODS.modules).toContain('startSelfUpdate');
    expect(ADAPTER_METHODS.runtime).toContain('seed');
    expect(CORE_METHODS).toContainEqual(['data', 'submitPlan']);
    expect(CORE_METHODS).toContainEqual(['supply', 'splitNpmSpec']);
  });

  it('能力键、协议文案键、状态来源、模块文本方法都来自清单', () => {
    expect(ADAPTER_CAPABILITY_KEYS).toEqual(['console', 'pluginMarket', 'browserBridge']);
    expect(PROFILE_TERM_KEYS).toEqual(['plugin', 'pluginOf', 'pluginThing', 'pluginArea']);
    expect(RUNTIME_STATUS_SOURCES).toEqual(['env', 'isolated', 'path']);
    expect(MODULE_TEXT_METHODS).toEqual([
      'runtimeInstallCommand', 'cliCatalogPath', 'vendorPluginsDir', 'pluginPackagePrefix', 'pluginManifestFile',
    ]);
  });

  it('清单与端口类型同构：方法表覆盖全部必填方法', () => {
    expectTypeOf<AdapterMethodTableValid<typeof ADAPTER_METHODS>>().toEqualTypeOf<true>();
  });

  it('负例：漏掉必填方法 data.submitPlan 的方法表不通过类型约束', () => {
    type MissingSubmitPlan = Omit<typeof ADAPTER_METHODS, 'data'> & { readonly data: readonly ['read'] };
    expectTypeOf<AdapterMethodTableValid<MissingSubmitPlan>>().toEqualTypeOf<false>();
  });
});
