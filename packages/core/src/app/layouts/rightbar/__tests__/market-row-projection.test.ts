import { describe, expect, it } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import { capabilityOf, libNeedOf, manifestOf, needStateOf } from '@dsh-workbench/shared/testing';
import {
  removedRow,
  restartRequiredRow,
  unconfirmedRow,
} from '../../market/market-rows/market-row-finalize';
import { projectMarketRow } from '../../market/market-rows/market-row-projection';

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
      refused: [],
      fallbackLabel: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(row?.dependencyIds).toEqual(['lib:libfoo']);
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

    expect(row?.actions).toContain('update-dependency');
    expect(row?.dependencyIds).toEqual(['lib:libfoo']);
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
      refused: [],
      fallbackLabel: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(row?.note?.params.requirements).toBe('dsh >=2.0.0、node >=20');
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
      refused: [],
      fallbackLabel: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(row?.hint).toMatchObject({
      key: 'panels.market.dshUpdateAlsoIncompatible',
      params: { requirements: 'dsh >=3.0.0、node >=22' },
    });
  });

  it('完全空的 requirements 不给更新提示的参数，备注参数保持空串', () => {
    const row = projectMarketRow({
      source: 'installed',
      module: {
        unit: 'coding-missions',
        pkg: '@a/coding-missions',
        installed: '0.3.2',
        latest: '0.4.0',
        latestBlocked: { kind: 'incompatible', requirements: {}, runtimeVersion: '1.0.0' },
        incompatible: { kind: 'incompatible', requirements: { '  ': '  ' }, runtimeVersion: '1.0.0' },
      },
      manifest: unit('coding-missions'),
      capability: undefined,
      refused: [],
      fallbackLabel: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(row?.hint).toEqual({ key: 'panels.market.updateIncompatible', detailOnly: true });
    expect(row?.note?.params.requirements).toBe('');
  });

  it('已发布标记的行不进入模块行与已安装行', () => {
    const capability = capabilityOf('inventory', [], { status: 'ok', released: true });
    const catalog = projectMarketRow({
      source: 'catalog',
      manifest: unit('inventory'),
      capabilities: { inventory: capability },
      entry: { installed: '1.0.0', pkg: '@a/inventory' },
      defaults: new Set(),
      changed: {},
      held: new Set(),
    });
    const installed = projectMarketRow({
      source: 'installed',
      module: { unit: 'inventory', pkg: '@a/inventory', installed: '1.0.0' },
      manifest: unit('inventory'),
      capability,
      refused: [],
      fallbackLabel: undefined,
      defaults: new Set(),
      changed: {},
    });

    expect(catalog).toBeUndefined();
    expect(installed).toBeUndefined();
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
      stateToken: 'moduleOutdated',
      actions: ['update-bundle', 'uninstall'],
      signals: expect.arrayContaining(['fixable', 'has-new']),
      moduleUpdate: { installed: '1.0.0', latest: '2.0.0', pkg: '@a/issues' },
    });
  });

  it('语义只经 kind / actions / signals 暴露，旧布尔标志不再出现在行上', () => {
    const cap = capabilityOf(
      'inventory',
      [needStateOf(libNeedOf('liba'), 'missing', { provision: 'ready' })],
      { status: 'missing' },
    );
    const row = projectMarketRow({
      source: 'catalog',
      manifest: unit('inventory'),
      capabilities: { inventory: cap },
      entry: undefined,
      defaults: new Set(),
      changed: {},
      held: new Set(),
    });

    expect(row).toMatchObject({ kind: 'module', actions: ['install'] });
    for (const key of [
      'canInstall',
      'canUpdate',
      'canUninstall',
      'updateFix',
      'updateDependency',
      'askAgent',
      'installDeps',
      'removeViaBundle',
      'broken',
      'confirmRetry',
      'plugin',
      'workbench',
    ]) {
      expect(row, key).not.toHaveProperty(key);
    }
  });

  it('overlay 重算语义：待重启收掉更新动作与「有新版本」，仍可卸载', () => {
    const cap = capabilityOf('inventory', [], { status: 'ok' });
    const row = projectMarketRow({
      source: 'catalog',
      manifest: unit('inventory'),
      capabilities: { inventory: cap },
      entry: { installed: '1.0.0', latest: '2.0.0', pkg: '@a/inventory' },
      defaults: new Set(),
      changed: {},
      held: new Set(),
    });

    expect(row?.actions).toEqual(['update-bundle', 'uninstall']);
    expect(row?.signals).toContain('has-new');

    const next = restartRequiredRow(row!);
    expect(next).toMatchObject({ state: 'inactive', actions: ['uninstall'] });
    expect(next.signals).not.toContain('has-new');
  });

  it('overlay 重算语义：已卸载带 removed 信号，确认耗尽带 retry 信号', () => {
    const cap = capabilityOf('inventory', [], { status: 'ok' });
    const row = projectMarketRow({
      source: 'catalog',
      manifest: unit('inventory'),
      capabilities: { inventory: cap },
      entry: { installed: '1.0.0', latest: '2.0.0', pkg: '@a/inventory' },
      defaults: new Set(),
      changed: {},
      held: new Set(),
    })!;

    expect(removedRow(row).signals).toContain('removed');
    expect(unconfirmedRow(row).signals).toContain('retry');
  });
});
