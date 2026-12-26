import { describe, expect, it } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import { capabilityOf, libNeedOf, manifestOf, needStateOf } from '@dsh-workbench/shared/testing';
import { projectMarketRow } from '../market-rows/market-row-projection';

function unit(id: string): UnitManifest {
  return manifestOf({ id, needs: [] });
}

describe('projectMarketRow', () => {
  it('已安装来源的「更新依赖」也带上 release-only 的依赖', () => {
    const dep = libNeedOf('libfoo');
    const capability = capabilityOf(
      'inventory',
      [needStateOf(dep, 'outdated', { release: true, missing: [] })],
      { status: 'outdated' },
    );
    const row = projectMarketRow({
      source: 'installed',
      module: { unit: 'inventory', pkg: '@a/inventory', installed: '1.0.0' },
      manifest: unit('inventory'),
      capability,
      label: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(row.updateDependency).toBe(true);
    expect(row.dependencyIds).toEqual(['lib:libfoo']);
  });

  it('模块清单来源与已安装来源用同一套依赖 ID 规则', () => {
    const dep = libNeedOf('libfoo');
    const capability = capabilityOf(
      'inventory',
      [needStateOf(dep, 'outdated', { release: true, missing: [] })],
      { status: 'outdated' },
    );
    const row = projectMarketRow({
      source: 'catalog',
      manifest: unit('inventory'),
      capabilities: { inventory: capability },
      entry: undefined,
      defaults: new Set(),
      changed: {},
      held: new Set(),
    });

    expect(row.updateDependency).toBe(true);
    expect(row.dependencyIds).toEqual(['lib:libfoo']);
  });

  it('已安装来源的提示使用共享短格式并滤掉空条目', () => {
    const row = projectMarketRow({
      source: 'installed',
      module: {
        unit: 'coding-missions',
        pkg: '@a/coding-missions',
        installed: '0.3.2',
        incompatible: {
          kind: 'incompatible',
          requirements: { 'engines.dsh': '>=2.0.0', node: '>=20', empty: '  ' },
          runtimeVersion: '1.0.0',
        },
      },
      manifest: unit('coding-missions'),
      capability: undefined,
      label: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(row.note?.params.requirements).toBe('dsh >=2.0.0、node >=20');
  });

  it('已安装来源的「新版也不兼容」提示使用共享短格式', () => {
    const row = projectMarketRow({
      source: 'installed',
      module: {
        unit: 'coding-missions',
        pkg: '@a/coding-missions',
        installed: '0.3.2',
        latest: '0.4.0',
        latestBlocked: {
          kind: 'incompatible',
          requirements: { 'engines.dsh': '>=3.0.0', node: '>=22' },
          runtimeVersion: '1.0.0',
        },
        incompatible: {
          kind: 'incompatible',
          requirements: { 'engines.dsh': '>=2.0.0' },
          runtimeVersion: '1.0.0',
        },
      },
      manifest: unit('coding-missions'),
      capability: undefined,
      label: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(row.hint).toMatchObject({
      key: 'panels.market.dshUpdateAlsoIncompatible',
      params: { requirements: 'dsh >=3.0.0、node >=22' },
    });
  });

  it('模块清单来源的决策映射直接在这里给出', () => {
    const cap = capabilityOf('issues', [needStateOf(libNeedOf('liba'), 'ok')], { status: 'ok' });
    const row = projectMarketRow({
      source: 'catalog',
      manifest: unit('issues'),
      capabilities: { issues: cap },
      entry: { installed: '1.0.0', latest: '2.0.0', pkg: '@a/issues' },
      defaults: new Set(),
      changed: {},
      held: new Set(),
    });

    expect(row).toMatchObject({
      state: 'installed',
      stateKey: 'panels.market.moduleOutdated',
      updateFix: true,
      moduleUpdate: { installed: '1.0.0', latest: '2.0.0', pkg: '@a/issues' },
    });
  });
});
