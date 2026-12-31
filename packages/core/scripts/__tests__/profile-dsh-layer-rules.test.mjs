import { describe, expect, it } from 'vitest';
import { exitCodeOf, summaryOf, verdictOf } from '../profile-dsh-layer-rules.mjs';

const layerEntry = (name, version) => ({ name: `@deepseek-ai/${name}`, version });

const runtimeOf = (pairs) => new Map(pairs.map(([name, version]) => [`@deepseek-ai/${name}`, version]));

describe('verdictOf', () => {
  it('同版全过', () => {
    const entry = layerEntry('dsh-a', '1.0.0');
    const verdict = verdictOf({
      runtimeVersion: '1.0.0',
      layer: [entry],
      runtime: runtimeOf([['dsh-a', '1.0.0']]),
    });
    expect(verdict).toEqual({
      runtimeVersion: '1.0.0',
      layerCount: 1,
      mismatchCount: 0,
      mismatches: [],
      unavailableCount: 0,
      unavailable: [],
      foreignCount: 0,
    });
    expect(Object.keys(verdict)).toEqual([
      'runtimeVersion',
      'layerCount',
      'mismatchCount',
      'mismatches',
      'unavailableCount',
      'unavailable',
      'foreignCount',
    ]);
  });

  it('layer 版本与运行时版本不一致、runtime 是运行时版本 → mismatch', () => {
    const entry = layerEntry('dsh-a', '0.9.0');
    const verdict = verdictOf({
      runtimeVersion: '1.0.0',
      layer: [entry],
      runtime: runtimeOf([['dsh-a', '1.0.0']]),
    });
    expect(verdict.mismatchCount).toBe(1);
    expect(verdict.mismatches).toEqual([entry]);
    expect(verdict.unavailableCount).toBe(0);
    expect(verdict.foreignCount).toBe(0);
  });

  it('runtime 里的版本不是运行时版本 → unavailable 并带 runtime 字段', () => {
    const entry = layerEntry('dsh-a', '1.0.0');
    const verdict = verdictOf({
      runtimeVersion: '1.0.0',
      layer: [entry],
      runtime: runtimeOf([['dsh-a', '0.5.0']]),
    });
    expect(verdict.unavailableCount).toBe(1);
    expect(verdict.unavailable).toEqual([{ ...entry, runtime: '0.5.0' }]);
    expect(verdict.mismatchCount).toBe(0);
    expect(verdict.foreignCount).toBe(0);
  });

  it('不在 runtime 层 → foreign', () => {
    const verdict = verdictOf({
      runtimeVersion: '1.0.0',
      layer: [layerEntry('dsh-a', '1.0.0'), layerEntry('dsh-b', '2.0.0')],
      runtime: runtimeOf([['dsh-a', '1.0.0']]),
    });
    expect(verdict.foreignCount).toBe(1);
    expect(verdict.mismatchCount).toBe(0);
    expect(verdict.unavailableCount).toBe(0);
    expect(verdict.layerCount).toBe(2);
  });

  it('runtime 未知时整体跳过，三档计数全 0', () => {
    const verdict = verdictOf({
      runtimeVersion: '1.0.0',
      layer: [layerEntry('dsh-a', '0.9.0'), layerEntry('dsh-b', '2.0.0')],
      runtime: undefined,
    });
    expect(verdict.layerCount).toBe(2);
    expect(verdict.mismatchCount).toBe(0);
    expect(verdict.unavailableCount).toBe(0);
    expect(verdict.foreignCount).toBe(0);
  });

  it('runtimeVersion 去空白；缺省时为空串', () => {
    expect(verdictOf({ runtimeVersion: ' 1.0.0 ', layer: [], runtime: new Map() }).runtimeVersion).toBe('1.0.0');
    expect(verdictOf({ layer: [], runtime: new Map() }).runtimeVersion).toBe('');
    expect(verdictOf({ runtimeVersion: null, layer: [], runtime: undefined }).runtimeVersion).toBe('');
  });
});

describe('summaryOf', () => {
  const verdict = {
    runtimeVersion: '1.0.0',
    runtimeKnown: true,
    layerCount: 12,
    mismatchCount: 7,
    mismatches: [1, 2, 3, 4, 5, 6, 7].map((index) => layerEntry(`m${index}`, index % 2 === 0 ? '2.0.0' : '1.0.0')),
    unavailableCount: 6,
    unavailable: [1, 2, 3, 4, 5, 6].map((index) => ({
      ...layerEntry(`u${index}`, '0.1.0'),
      runtime: '0.2.0',
    })),
    foreignCount: 3,
  };

  it('字段齐全，sample 只取前 5 条', () => {
    expect(summaryOf(verdict)).toEqual({
      runtimeVersion: '1.0.0',
      runtimeKnown: true,
      layerCount: 12,
      mismatchCount: 7,
      mismatchSample: [
        '@deepseek-ai/m1@1.0.0',
        '@deepseek-ai/m2@2.0.0',
        '@deepseek-ai/m3@1.0.0',
        '@deepseek-ai/m4@2.0.0',
        '@deepseek-ai/m5@1.0.0',
      ],
      mismatchVersions: ['1.0.0', '2.0.0'],
      unavailableCount: 6,
      unavailableSample: [
        '@deepseek-ai/u1@0.1.0',
        '@deepseek-ai/u2@0.1.0',
        '@deepseek-ai/u3@0.1.0',
        '@deepseek-ai/u4@0.1.0',
        '@deepseek-ai/u5@0.1.0',
      ],
      foreignCount: 3,
    });
  });

  it('mismatchVersions 去重并排序；样本为空时给空数组', () => {
    const empty = summaryOf({
      runtimeVersion: '',
      runtimeKnown: false,
      layerCount: 0,
      mismatchCount: 0,
      mismatches: [],
      unavailableCount: 0,
      unavailable: [],
      foreignCount: 0,
    });
    expect(empty.mismatchSample).toEqual([]);
    expect(empty.mismatchVersions).toEqual([]);
    expect(empty.unavailableSample).toEqual([]);
    expect(empty.runtimeKnown).toBe(false);
    const repeated = summaryOf({
      ...verdict,
      mismatches: [layerEntry('a', '2.0.0'), layerEntry('b', '1.0.0'), layerEntry('c', '2.0.0')],
      mismatchCount: 3,
    });
    expect(repeated.mismatchVersions).toEqual(['1.0.0', '2.0.0']);
  });
});

describe('exitCodeOf', () => {
  it('无 mismatch 退 0，有 mismatch 退 1', () => {
    expect(exitCodeOf({ mismatchCount: 0 })).toBe(0);
    expect(exitCodeOf({ mismatchCount: 2 })).toBe(1);
  });
});

describe('profile-dsh-layer 入口', () => {
  it('被 import 时不执行 main，导出仍可用', async () => {
    const mod = await import('../profile-dsh-layer.mjs');
    expect(mod.SCOPE).toBe('@deepseek-ai');
    expect(mod.RUNTIME_PACKAGE).toBe('@deepseek-ai/dsh');
    expect(mod.dshPackageNameOf('dsh')).toBe(true);
    expect(mod.dshPackageNameOf('dsh-a')).toBe(true);
    expect(mod.dshPackageNameOf('other')).toBe(false);
    expect(typeof mod.readProfileLayer).toBe('function');
    expect(typeof mod.dshPackageDirOf).toBe('function');
    expect(typeof mod.readRuntimeLayer).toBe('function');
    expect(typeof mod.checkProfile).toBe('function');
    expect(mod.verdictOf).toBe(verdictOf);
  });
});
