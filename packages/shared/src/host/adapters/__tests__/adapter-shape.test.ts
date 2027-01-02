import { describe, expect, it } from 'vitest';
import {
  ADAPTER_CAPABILITY_KEYS,
  ADAPTER_IDENTITY_TEXT_FIELDS,
  ADAPTER_MEMBERS,
  ADAPTER_METHODS,
  LEGACY_V2_DATA_METHODS,
  MODULE_TEXT_METHODS,
  PROFILE_TERM_KEYS,
  REQUIRED_ADAPTER_MEMBERS,
  RUNTIME_STATUS_SOURCES,
  SUPPLY_METHODS,
  requiredAdapterMethodsOf,
} from '../adapter-shape.js';

describe('适配器形状事实', () => {
  it('成员名、必填成员与身份字段只有一份清单', () => {
    expect(ADAPTER_MEMBERS).toEqual([
      'data', 'libs', 'browserBridge', 'supply', 'profile', 'probe', 'runtime', 'plugins',
    ]);
    expect(REQUIRED_ADAPTER_MEMBERS).toEqual(['data', 'supply', 'runtime']);
    expect(ADAPTER_IDENTITY_TEXT_FIELDS).toEqual(['id', 'version']);
  });

  it('方法表覆盖每个端口的必填方法，supply 分 env / modules 两栏', () => {
    expect(ADAPTER_METHODS.data).toEqual(['read', 'plan']);
    expect(LEGACY_V2_DATA_METHODS).toEqual(['read', 'request', 'requestMany', 'submit', 'plan', 'submitPlan']);
    expect(requiredAdapterMethodsOf('data', 2)).toEqual(LEGACY_V2_DATA_METHODS);
    expect(requiredAdapterMethodsOf('data', 3)).toEqual(['read', 'plan']);
    expect(SUPPLY_METHODS.env).toContain('splitNpmSpec');
    expect(SUPPLY_METHODS.modules).toContain('startSelfUpdate');
    expect(ADAPTER_METHODS.runtime).toContain('seed');
  });

  it('能力键、协议文案键、状态来源、模块文本方法都来自清单', () => {
    expect(ADAPTER_CAPABILITY_KEYS).toEqual(['console', 'pluginMarket', 'browserBridge']);
    expect(PROFILE_TERM_KEYS).toEqual(['plugin', 'pluginOf', 'pluginThing', 'pluginArea']);
    expect(RUNTIME_STATUS_SOURCES).toEqual(['env', 'isolated', 'path']);
    expect(MODULE_TEXT_METHODS).toEqual([
      'runtimeInstallCommand', 'cliCatalogPath', 'vendorPluginsDir', 'pluginPackagePrefix', 'pluginManifestFile',
    ]);
  });
});
