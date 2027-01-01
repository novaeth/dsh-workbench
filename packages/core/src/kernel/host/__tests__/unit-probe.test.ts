import { describe, expect, it, vi } from 'vitest';
import type { Need, UnitCapability, UnitManifest } from '@dsh-workbench/shared/host-internal/unit';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { UnitProbeOptions } from '../unit-probe';
import { createUnitProbe, probeRosterOf } from '../unit-probe';

const extension: Need = { kind: 'extension', runtime: 'opencli', name: 'demo', purpose: '测试' };

const seam = {} as unknown as Seam;

function capabilityOf(unit: string): UnitCapability {
  return { unit, status: 'missing', needs: [] };
}

function manifestOf(id: string, needs: readonly Need[] = []): UnitManifest {
  return {
    id,
    titleKey: `${id}.title`,
    card: null,
    tools: [],
    host: { inject: [] },
    ...(needs.length === 0 ? {} : { needs }),
  };
}

describe('能力读的名单：已装模块一律给结论', () => {
  it('★ 已装但没声明 needs 的模块也进名单 —— 不进的话详情页永远说「暂时读不到依赖」', () => {
    const roster = probeRosterOf(
      [manifestOf('zentao-bugs'), manifestOf('panels'), manifestOf('argocd', [extension])],
      new Set(['zentao-bugs', 'argocd']),
    );

    expect(roster.map((manifest) => manifest.id)).toEqual(['zentao-bugs', 'argocd']);
  });

  it('没装但声明了 needs 的单元照旧进名单（按插件合成 / 工作台自有单元的探法不变）', () => {
    const roster = probeRosterOf([manifestOf('plugin:demo', [extension])], new Set());

    expect(roster.map((manifest) => manifest.id)).toEqual(['plugin:demo']);
  });

  it('★ 名单里、needs 为空 → 照样探，给 ok 结论（不再早退成「没有结论」）', async () => {
    const probe = vi.fn(async (_options: UnitProbeOptions) => [
      { unit: 'zentao-bugs', status: 'ok' as const, needs: [] },
    ]);
    const probeOne = createUnitProbe({
      seam,
      runtimeCommands: {},
      inputs: () => [{ unit: 'zentao-bugs', needs: [] }],
      released: () => false,
      probe,
    });

    const found = await probeOne('zentao-bugs');

    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls[0]?.[0]?.units).toEqual([{ unit: 'zentao-bugs', needs: [] }]);
    expect(found).toEqual({ unit: 'zentao-bugs', status: 'ok', needs: [], released: false });
  });
});

describe('单元探针：按声明探，不要求单元已经注册', () => {
  it('★ 单元不在注册表里、但给了声明：照探，并把结论挂上 released', async () => {
    const probe = vi.fn(async (_options: UnitProbeOptions) => [capabilityOf('argocd')]);
    const probeOne = createUnitProbe({
      seam,
      runtimeCommands: { opencli: 'opencli' },
      inputs: () => [],
      released: () => true,
      probe,
    });

    const found = await probeOne('argocd', true, [extension]);

    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls[0]?.[0]).toMatchObject({
      force: true,
      units: [{ unit: 'argocd', needs: [extension] }],
    });
    expect(found).toMatchObject({ unit: 'argocd', status: 'missing', released: true });
  });

  it('注册表里已经有它 → 探的是整张表，不是只补一条', async () => {
    const probe = vi.fn(async (_options: UnitProbeOptions) => [capabilityOf('argocd'), capabilityOf('issues')]);
    const probeOne = createUnitProbe({
      seam,
      runtimeCommands: {},
      inputs: () => [
        { unit: 'issues', needs: [extension] },
        { unit: 'argocd', needs: [extension] },
      ],
      released: () => false,
      probe,
    });

    await probeOne('argocd');

    expect(probe.mock.calls[0]?.[0]?.units.map((input) => input.unit)).toEqual(['issues', 'argocd']);
  });

  it('★ 显式给了声明：注册表里那一条按新声明探，不拿旧的凑', async () => {
    const coding: Need = { kind: 'extension', runtime: 'opencli', name: 'coding', purpose: '测试' };
    const probe = vi.fn(async (_options: UnitProbeOptions) => [capabilityOf('argocd')]);
    const probeOne = createUnitProbe({
      seam,
      runtimeCommands: {},
      inputs: () => [
        { unit: 'issues', needs: [extension] },
        { unit: 'argocd', needs: [] },
      ],
      released: () => false,
      probe,
    });

    await probeOne('argocd', true, [coding]);

    expect(probe.mock.calls[0]?.[0]?.units).toEqual([
      { unit: 'issues', needs: [extension] },
      { unit: 'argocd', needs: [coding] },
    ]);
  });

  it('没声明也没注册 → 不探，直接给不出结论', async () => {
    const probe = vi.fn(async (_options: UnitProbeOptions) => []);
    const probeOne = createUnitProbe({ seam, runtimeCommands: {}, inputs: () => [], released: () => false, probe });

    expect(await probeOne('ghost')).toBeUndefined();
    expect(probe).not.toHaveBeenCalled();
  });
});
