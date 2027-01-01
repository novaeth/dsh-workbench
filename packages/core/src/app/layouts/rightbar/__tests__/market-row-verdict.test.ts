import { describe, expect, it } from 'vitest';
import {
  capabilityOf,
  envNeedOf,
  extensionNeedOf,
  libNeedOf,
  manifestOf,
  needStateOf,
} from '@dsh-workbench/shared/testing';
import {
  catalogFactsOf,
  installedFactsOf,
  type MarketRowVerdictFacts,
} from '../../market/market-rows/market-row-facts';
import { rowVerdictOf } from '../../market/market-rows/market-row-verdict';

function facts(overrides: Partial<MarketRowVerdictFacts> = {}): MarketRowVerdictFacts {
  return {
    ...installedFactsOf({
      module: { unit: 'unit', pkg: '@a/unit', installed: '1.0.0' },
      manifest: manifestOf({ id: 'unit', needs: [] }),
      capability: undefined,
      capabilityRead: true,
      refused: [],
    }),
    ...overrides,
  };
}

describe('市场行裁决：一条能力优先链服务两种来源', () => {
  it('★ 非 ok 的能力结论不再被已安装来源吞成 installed', () => {
    expect(
      rowVerdictOf(facts({ capability: capabilityOf('unit', [], { status: 'missing' }) })).state,
    ).toBe('missing');
    expect(
      rowVerdictOf(facts({ capability: capabilityOf('unit', [], { status: 'unsupported' }) })).state,
    ).toBe('unsupported');
    const failed = rowVerdictOf(
      facts({ capability: capabilityOf('unit', [], { status: 'failed', detail: '启动炸了' }) }),
    );
    expect(failed.state).toBe('broken');
    expect(failed.stateToken).toBe('startupFailed');
    expect(failed.problem).toEqual({ kind: 'startup', detail: '启动炸了' });
  });

  it('★ 只差依赖的 outdated 折成已安装并给依赖更新，非依赖 outdated 是需更新', () => {
    const depOnly = rowVerdictOf(
      facts({
        capability: capabilityOf(
          'unit',
          [needStateOf(libNeedOf('libfoo'), 'outdated', { missing: [] })],
          { status: 'outdated' },
        ),
      }),
    );
    expect(depOnly.state).toBe('installed');
    expect(depOnly.stateToken).toBe('depsHaveUpdate');
    expect(depOnly.canUpdate).toBe(true);

    const needsUpdate = rowVerdictOf(
      facts({
        capability: capabilityOf(
          'unit',
          [needStateOf(extensionNeedOf('demo'), 'outdated', { missing: ['x'] })],
          { status: 'outdated' },
        ),
      }),
    );
    expect(needsUpdate.state).toBe('needs-update');
    expect(needsUpdate.hint).toEqual({ key: 'panels.market.noExecutableCommand' });
  });

  it('★ 能力未读看 checking；读不到结论按是否装着与清单依赖分开', () => {
    const checking = rowVerdictOf(facts({ capabilityRead: false, onDisk: false }));
    expect(checking.state).toBe('checking');
    expect(checking.onMachine).toBe(false);

    expect(
      rowVerdictOf(facts({ capability: capabilityOf('unit', [], { status: 'unchecked' }) })).state,
    ).toBe('unchecked');

    const withoutRead = rowVerdictOf(facts({ capability: undefined }));
    expect(withoutRead.state).toBe('installed');

    const needsProbe = rowVerdictOf(
      facts({
        capability: undefined,
        manifest: manifestOf({ id: 'unit', needs: [extensionNeedOf('demo')] }),
      }),
    );
    expect(needsProbe.state).toBe('unknown');
  });
});

describe('市场行裁决：onMachine 与可用动作由事实直接给出', () => {
  it('★ 装上与否看 onDisk 与能力挂载，不再从状态集反推', () => {
    const mounted = rowVerdictOf(
      facts({ onDisk: false, capability: capabilityOf('unit', [], { status: 'ok' }) }),
    );
    expect(mounted.state).toBe('installed');
    expect(mounted.onMachine).toBe(true);
    expect(mounted.canUninstall).toBe(true);

    const absent = rowVerdictOf(
      facts({ onDisk: false, capability: capabilityOf('unit', [], { status: 'missing' }) }),
    );
    expect(absent.state).toBe('missing');
    expect(absent.onMachine).toBe(false);
    expect(absent.canUninstall).toBe(false);

    const onDisk = rowVerdictOf(
      facts({ onDisk: true, capability: capabilityOf('unit', [], { status: 'missing' }) }),
    );
    expect(onDisk.state).toBe('missing');
    expect(onDisk.onMachine).toBe(true);
    expect(onDisk.canUninstall).toBe(true);
  });

  it('★ 可安装看来源解析与盘上档位：没装能装，装着缺依赖锁住', () => {
    const capability = capabilityOf(
      'unit',
      [needStateOf(extensionNeedOf('demo'), 'missing', { provision: 'ready' })],
      { status: 'missing' },
    );
    const installable = rowVerdictOf(
      facts({ capability, onDisk: false, installed: undefined }),
    );
    expect(installable.canInstall).toBe(true);

    const locked = rowVerdictOf(facts({ capability, onDisk: true }));
    expect(locked.canInstall).toBe(false);
  });
});

describe('市场行裁决：不兼容、拒绝与备注提示优先级', () => {
  it('★ 不兼容压过能力结论，备注与详情提示都给', () => {
    const blocked = rowVerdictOf(
      facts({
        capability: capabilityOf('unit', [], { status: 'missing' }),
        incompatible: {
          kind: 'incompatible',
          requirements: { 'engines.dsh': '>=2.0.0' },
          runtimeVersion: '1.0.0',
        },
      }),
    );
    expect(blocked.state).toBe('blocked');
    expect(blocked.level).toBe('unusable');
    expect(blocked.stateToken).toBeUndefined();
    expect(blocked.rowHint).toMatchObject({ key: 'panels.market.dshIncompatibleHost' });
    expect(blocked.note?.key).toBe('panels.market.dshIncompatibleNote');
    expect(blocked.hint).toMatchObject({
      key: 'panels.market.dshIncompatibleWaiting',
      detailOnly: true,
    });
    expect(blocked.updateFix).toBe(false);
  });

  it('★ 不兼容更新：备注不被更新遮掉，提示走被挡原因', () => {
    const row = rowVerdictOf(
      facts({
        latest: '2.0.0',
        incompatible: {
          kind: 'incompatible',
          requirements: { 'engines.dsh': '>=2.0.0' },
          runtimeVersion: '1.0.0',
        },
        blocked: { kind: 'needs-workbench' },
      }),
    );
    expect(row.note?.key).toBe('panels.market.dshIncompatibleNote');
    expect(row.hint).toEqual({ key: 'panels.market.updateNeedsWorkbench', detailOnly: true });
    expect(row.updateFix).toBe(false);
  });

  it('★ 拒绝压过能力结论；能力备注在有更新时让位，没更新时照给', () => {
    const refused = rowVerdictOf(facts({ refused: ['声明坏了'], manifest: undefined }));
    expect(refused.state).toBe('unusable');
    expect(refused.stateToken).toBe('notLoaded');
    expect(refused.note).toEqual({ key: 'panels.market.moduleRefused', params: {} });

    const capability = capabilityOf(
      'unit',
      [needStateOf(envNeedOf('API_KEY'), 'missing', { provision: 'env-missing' })],
      { status: 'missing' },
    );
    const withUpdate = rowVerdictOf(facts({ capability, latest: '2.0.0' }));
    expect(withUpdate.state).toBe('missing');
    expect(withUpdate.note).toBeUndefined();

    const noUpdate = rowVerdictOf(facts({ capability }));
    expect(noUpdate.note).toEqual({
      key: 'panels.market.needEnv',
      params: { env: 'API_KEY' },
    });
  });

  it('★ 未知提示分得清没挂上、探不动与清单要求依赖', () => {
    expect(
      rowVerdictOf(facts({ manifest: undefined, capability: undefined })).hint,
    ).toEqual({ key: 'panels.market.notMountedHint' });

    const unchecked = rowVerdictOf(
      facts({ manifest: undefined, capability: capabilityOf('unit', [], { status: 'unchecked' }) }),
    );
    expect(unchecked.state).toBe('unknown');
    expect(unchecked.hint).toEqual({ key: 'panels.market.uncheckedHint' });

    const needsProbe = rowVerdictOf(
      facts({
        capability: undefined,
        manifest: manifestOf({ id: 'unit', needs: [libNeedOf('libfoo')] }),
      }),
    );
    expect(needsProbe.state).toBe('unknown');
    expect(needsProbe.hint).toEqual({ key: 'panels.market.uncheckedHint' });
  });
});

describe('市场行裁决事实的两个来源构造器', () => {
  it('★ 模块清单来源：本地 / 盘上 / 漂移 / 包名回落 / 经 bundle 卸载都在构造器里派生', () => {
    const facts = catalogFactsOf({
      manifest: manifestOf({ id: 'unit', needs: [] }),
      capability: undefined,
      capabilityRead: true,
      entry: {
        installed: '1.0.0',
        declared: '1.0.1',
        local: true,
        market: { pkg: '@b/unit' } as never,
      } as never,
      held: new Set(['unit']),
    });

    expect(facts).toMatchObject({
      local: true,
      onDisk: true,
      drifted: true,
      driftPkg: '@b/unit',
      updatePkg: undefined,
      removeViaBundle: true,
      held: new Set(['unit']),
    });
    expect(catalogFactsOf({
      manifest: manifestOf({ id: 'unit', needs: [] }),
      capability: undefined,
      capabilityRead: false,
      entry: undefined,
      held: new Set(),
    })).toMatchObject({ local: false, onDisk: false, drifted: false, removeViaBundle: false });
  });

  it('★ 已安装来源：本地不收新版与声明版本；有新版本时不再算漂移，旧版不兼容让位', () => {
    const local = installedFactsOf({
      module: {
        unit: 'unit',
        pkg: '@a/unit',
        installed: '1.0.0',
        local: true,
        latest: '2.0.0',
        declared: '1.0.1',
        latestBlocked: { kind: 'needs-workbench' },
      },
      manifest: undefined,
      capability: undefined,
      capabilityRead: true,
      refused: [],
    });
    expect(local).toMatchObject({
      local: true,
      latest: undefined,
      declared: undefined,
      blocked: undefined,
      drifted: false,
    });

    const outdated = installedFactsOf({
      module: {
        unit: 'unit',
        pkg: '@a/unit',
        installed: '1.0.0',
        latest: '2.0.0',
        declared: '1.0.1',
        latestBlocked: { kind: 'needs-workbench' },
      },
      manifest: undefined,
      capability: undefined,
      capabilityRead: true,
      refused: [],
    });
    expect(outdated).toMatchObject({
      latest: '2.0.0',
      declared: '1.0.1',
      blocked: { kind: 'needs-workbench' },
      drifted: false,
      removeViaBundle: true,
    });

    const drifted = installedFactsOf({
      module: { unit: 'unit', pkg: '@a/unit', installed: '1.0.0', declared: '1.0.1' },
      manifest: undefined,
      capability: undefined,
      capabilityRead: false,
      refused: ['坏了'],
    });
    expect(drifted).toMatchObject({
      capabilityRead: false,
      refused: ['坏了'],
      drifted: true,
      latest: undefined,
      blocked: undefined,
    });
  });
});
