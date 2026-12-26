import { describe, expect, it } from 'vitest';
import type { UnitCapability } from '@dsh-workbench/shared';
import type { MarketRow } from '../../rightbar/market-rows/market-rows';
import { marketSceneOf, marketUnitUsableOf } from '../market/market-scene';

function capability(status: UnitCapability['status'], released = false): UnitCapability {
  return { unit: 'u', status, needs: [], ...(released ? { released: true } : {}) };
}

describe('marketUnitUsableOf', () => {
  it('★ 能力结论到「能用」的视图与市场显示同一套：ok / degraded / unchecked 能用，其余不能用', () => {
    const usable = marketUnitUsableOf({
      ok: capability('ok'),
      degraded: capability('degraded'),
      unchecked: capability('unchecked'),
      missing: capability('missing'),
      unsupported: capability('unsupported'),
      failed: capability('failed'),
      released: capability('ok', true),
    });

    expect(usable.get('ok')).toBe(true);
    expect(usable.get('degraded')).toBe(true);
    expect(usable.get('unchecked')).toBe(true);
    expect(usable.get('missing')).toBe(false);
    expect(usable.get('unsupported')).toBe(false);
    expect(usable.get('failed')).toBe(false);
    expect(usable.get('released')).toBe(false);
  });

  it('★ 没有宿主能力读数时不做判断，返回空表', () => {
    expect([...marketUnitUsableOf(null).entries()]).toEqual([]);
  });
});

describe('marketSceneOf', () => {
  it('★ 显示行按工作台自更新、市场行、已装行、插件行的顺序拼好，并带上同一份可用性', () => {
    const scene = marketSceneOf({
      manifests: [],
      capabilities: {},
      self: { id: 'workbench' } as unknown as MarketRow,
      pluginList: [{ id: 'plugin' } as unknown as MarketRow],
    });

    expect(scene.displayRows.map((row) => row.id)).toEqual(['workbench', 'plugin']);
    expect(scene.rows).toEqual([]);
    expect(scene.shared).toEqual([]);
    expect(scene.unitUsable.size).toBe(0);
  });
});
