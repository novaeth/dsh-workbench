import { describe, expect, it } from 'vitest';
import type { UnitCapability } from '@dsh-workbench/shared';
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
  it('★ 只返回行来源与可用性，最终显示行交给 deriveMarketDisplay 统一拼装', () => {
    const scene = marketSceneOf({
      manifests: [],
      capabilities: { u: capability('ok') },
    });

    expect(scene.rows).toEqual([]);
    expect(scene.shared).toEqual([]);
    expect(scene.installedList).toEqual([]);
    expect(scene.unitUsable.get('u')).toBe(true);
    expect('displayRows' in scene).toBe(false);
  });
});
