import { describe, expect, it } from 'vitest';
import {
  capabilityOf,
  envNeedOf,
  extensionNeedOf,
  libNeedOf,
  manifestOf,
  needStateOf,
} from '@dsh-workbench/shared/testing';
import { rowVerdictOf, type MarketRowVerdictFacts } from '../market-rows/market-row-verdict';

function facts(overrides: Partial<MarketRowVerdictFacts> = {}): MarketRowVerdictFacts {
  return {
    id: 'unit',
    manifest: manifestOf({ id: 'unit', needs: [] }),
    capability: undefined,
    capabilityRead: true,
    refused: [],
    incompatible: undefined,
    installed: '1.0.0',
    latest: undefined,
    declared: undefined,
    blocked: undefined,
    installedBlocked: undefined,
    latestUnavailable: undefined,
    local: false,
    onDisk: true,
    spec: undefined,
    registry: undefined,
    registryManaged: undefined,
    pkg: '@a/unit',
    market: undefined,
    versions: undefined,
    drifted: false,
    driftPkg: '@a/unit',
    updatePkg: '@a/unit',
    held: new Set(),
    removeViaBundle: true,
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
    expect(failed.stateKey).toBe('panels.market.startupFailed');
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
    expect(depOnly.stateKey).toBe('panels.market.depsHaveUpdate');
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
    expect(blocked.stateKey).toBeUndefined();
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
    expect(refused.stateKey).toBe('panels.market.notLoaded');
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
