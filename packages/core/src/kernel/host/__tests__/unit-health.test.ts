import { describe, expect, it } from 'vitest';
import type { UnitManifestRefusal } from '@dsh-workbench/shared';
import { createUnitHealth, refusalRowsFrom } from '../unit-health';

function healthOf(options: {
  readonly mounted?: readonly string[];
  readonly refusals?: readonly UnitManifestRefusal[];
  readonly failures?: Readonly<Record<string, string>>;
}) {
  return createUnitHealth({
    failureOf: (unit) => options.failures?.[unit],
    units: {
      all: () => (options.mounted ?? []).map((unit) => ({ unit })),
      refusals: () => options.refusals ?? [],
    },
  });
}

describe('unit-health：失败与被拒的唯一只读读面', () => {
  it('失败事实按 unit 取（来自 lifecycle 的同一份）', () => {
    const health = healthOf({ failures: { demo: 'routes 少了 overview' } });

    expect(health.failureOf('demo')).toBe('routes 少了 overview');
    expect(health.failureOf('other')).toBeUndefined();
  });

  it('同一 unit 被拒多次时 refusalOf 与 refusals 都取最新一条', () => {
    const health = healthOf({
      refusals: [
        { unit: 'jj-news', pkg: '@x/a', reasons: ['旧理由'] },
        { unit: 'jj-news', pkg: '@x/a', reasons: ['新理由'] },
        { unit: 'ghost', reasons: ['没装'] },
      ],
    });

    expect(health.refusalOf('jj-news')).toEqual({ unit: 'jj-news', pkg: '@x/a', reasons: ['新理由'] });
    expect(health.refusalOf('ghost')?.reasons).toEqual(['没装']);
    expect(health.refusalOf('nobody')).toBeUndefined();
    expect(health.refusals()).toEqual([
      { unit: 'jj-news', pkg: '@x/a', reasons: ['新理由'] },
      { unit: 'ghost', reasons: ['没装'] },
    ]);
  });

  it('声明事实按 unit 取，没写 unit 的拒绝不往外带', () => {
    const health = healthOf({
      mounted: ['demo'],
      refusals: [{ unit: '', reasons: ['旧形状'] }],
    });

    expect(health.declaredOf('demo')).toBe(true);
    expect(health.declaredOf('ghost')).toBe(false);
    expect(health.refusals()).toEqual([]);
    expect(health.refusalOf('')).toBeUndefined();
  });

  it('拒绝去重列表保留 pkg 缺省时不写 undefined 键', () => {
    const rows = refusalRowsFrom([{ unit: 'ghost', reasons: ['没装'] }]);

    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['reasons', 'unit']);
  });
});
