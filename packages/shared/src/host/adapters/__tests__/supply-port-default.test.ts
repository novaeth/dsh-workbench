import { describe, expect, it } from 'vitest';
import { PLUGIN_ID } from '../../../config/constants.js';
import { createSupplyPort } from '../supply-port-default.js';

function port(overrides: Partial<Parameters<typeof createSupplyPort>[0]> = {}) {
  return createSupplyPort({
    isolatedRoot: () => '/tmp/root',
    isolatedHome: () => '/tmp/home',
    ...overrides,
  });
}

describe('共享默认 supply 端口', () => {
  it('env / modules 都带同一套实现，差异项覆盖默认实现', () => {
    const one = port({ isolatedRoot: () => '/tmp/custom' });

    expect(one.env.latestVersion).toBe(one.latestVersion);
    expect(one.modules.isolatedRoot).toBe(one.isolatedRoot);
    expect(one.isolatedRoot()).toBe('/tmp/custom');
    expect(one.isolatedHome()).toBe('/tmp/home');
  });

  it('不支持的能力返回固定拒绝，没有可选能力时不挂那些成员', () => {
    const one = port();

    expect(one.resolvePluginSource(undefined, {})).toEqual({ ok: false, problem: 'not-declared' });
    expect(one.pluginInstallPlan({ spec: 'x', command: 'opencli' })).toEqual({ ok: false, problem: 'not-declared' });
    expect(one.cliCatalogPath).toBeUndefined();
    expect(one.vendorPluginsDir).toBeUndefined();
    expect(one.pluginPackagePrefix).toBeUndefined();
    expect(one.unreadableModules).toBeUndefined();
  });

  it('自更新默认不起、恢复命令指向插件安装', async () => {
    const one = port();

    expect(await one.packageRouteOf({ spec: 'x' })).toBeUndefined();
    expect(one.startSelfUpdate({ dshHome: '/tmp/home' } as never, () => undefined)).toEqual({
      started: false,
      paths: {
        dir: '/tmp/home/self-update',
        planFile: '',
        marker: '',
        log: '',
        versionsDir: '',
      },
      forward: '',
    });
    expect(one.recoveryCommand({ profile: '/tmp/p', version: '1.2.3' })).toBe(
      `dsh plugin --profile /tmp/p add ${PLUGIN_ID}@1.2.3`,
    );
  });

  it('beforeLibInstall / afterLibInstall / createRegistryNotebook 有默认实现', () => {
    const one = port();

    expect(one.beforeLibInstall()).toBeUndefined();
    expect(one.afterLibInstall()).toBeUndefined();
    const notebook = one.createRegistryNotebook('/tmp/none');
    expect(notebook.sources()).toEqual([]);
    expect(notebook.remember([])).toEqual([]);
  });
});
