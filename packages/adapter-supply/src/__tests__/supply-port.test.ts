import { describe, expect, it } from 'vitest';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { createSupplyPort } from '../supply-port.js';

function port(overrides: Partial<Parameters<typeof createSupplyPort>[0]> = {}) {
  return createSupplyPort({
    isolatedRoot: () => '/tmp/root',
    isolatedHome: () => '/tmp/home',
    ...overrides,
  });
}

describe('共享默认 supply 端口', () => {
  it('env / modules 分两组给默认实现，差异项覆盖默认实现', () => {
    const one = port({ isolatedRoot: () => '/tmp/custom' });

    expect(one.env.latestVersion).toBeTypeOf('function');
    expect(one.modules.installedRoster).toBeTypeOf('function');
    expect(one.modules.isolatedRoot()).toBe('/tmp/custom');
    expect(one.modules.isolatedHome()).toBe('/tmp/home');
    expect('latestVersion' in one.modules).toBe(false);
    expect('installedRoster' in one.env).toBe(false);
    expect('env' in one.env).toBe(false);
    expect('modules' in one.modules).toBe(false);
  });

  it('不支持的能力返回固定拒绝，没有可选能力时不挂那些成员', () => {
    const one = port();

    expect(one.env.resolvePluginSource(undefined, {})).toEqual({ ok: false, problem: 'not-declared' });
    expect(one.env.pluginInstallPlan({ spec: 'x', command: 'opencli' })).toEqual({ ok: false, problem: 'not-declared' });
    expect(one.modules.cliCatalogPath).toBeUndefined();
    expect(one.modules.vendorPluginsDir).toBeUndefined();
    expect(one.modules.pluginPackagePrefix).toBeUndefined();
    expect(one.modules.installedRoster('/tmp/none').manifest).toBeUndefined();
  });

  it('自更新默认不起、恢复命令指向插件安装', async () => {
    const one = port();

    expect(await one.modules.packageRouteOf({ spec: 'x' })).toBeUndefined();
    expect(one.modules.startSelfUpdate({ dshHome: '/tmp/home' } as never, () => undefined)).toEqual({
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
    expect(one.env.recoveryCommand({ profile: '/tmp/p', version: '1.2.3' })).toBe(
      `dsh plugin --profile /tmp/p add ${PLUGIN_ID}@1.2.3`,
    );
  });

  it('beforeLibInstall / afterLibInstall / createRegistryNotebook 有默认实现', () => {
    const one = port();

    expect(one.modules.beforeLibInstall()).toBeUndefined();
    expect(one.modules.afterLibInstall()).toBeUndefined();
    const notebook = one.modules.createRegistryNotebook('/tmp/none');
    expect(notebook.sources()).toEqual([]);
    expect(notebook.remember([])).toEqual([]);
  });
});
