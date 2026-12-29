import { describe, expect, it } from 'vitest';
import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { sharedTargetLandedOf } from '../market-transaction/market-shared-landed';

function factsOf(patch: Partial<MarketSnapshotFacts>): MarketSnapshotFacts {
  return {
    installed: [],
    versions: [],
    plugins: [],
    workbenchVersion: null,
    selfUpdate: null,
    capabilities: {},
    ...patch,
  };
}

function need(status: 'ok' | 'outdated') {
  return { id: 'n', kind: 'lib' as const, name: 'foo', status, detail: '' };
}

describe('shared 目标的落地判定', () => {
  it('能力探测不可得（null）不算落地', () => {
    expect(sharedTargetLandedOf(factsOf({ capabilities: null }), 'shared:lib:foo')).toBe(false);
  });

  it('同名 need 不是 ok 不算落地；ok 才算', () => {
    expect(
      sharedTargetLandedOf(
        factsOf({ capabilities: { a: { unit: 'a', status: 'ok', needs: [need('outdated')] } } }),
        'shared:lib:foo',
      ),
    ).toBe(false);
    expect(
      sharedTargetLandedOf(
        factsOf({ capabilities: { a: { unit: 'a', status: 'ok', needs: [need('ok')] } } }),
        'shared:lib:foo',
      ),
    ).toBe(true);
  });

  it('插件 broken 或有新版本不算落地；追上了才算', () => {
    expect(
      sharedTargetLandedOf(
        factsOf({ plugins: [{ kind: 'runtime-plugin', pkg: 'foo', name: 'foo', broken: true }] }),
        'shared:lib:foo',
      ),
    ).toBe(false);
    expect(
      sharedTargetLandedOf(
        factsOf({ plugins: [{ kind: 'runtime-plugin', pkg: 'foo', name: 'foo', installed: '1.0.0', latest: '1.1.0' }] }),
        'shared:lib:foo',
      ),
    ).toBe(false);
    expect(
      sharedTargetLandedOf(
        factsOf({ plugins: [{ kind: 'runtime-plugin', pkg: 'foo', name: 'foo', installed: '1.1.0', latest: '1.1.0' }] }),
        'shared:lib:foo',
      ),
    ).toBe(true);
  });

  it('不是 shared 目标时不算落地', () => {
    expect(sharedTargetLandedOf(factsOf({}), 'unit:foo')).toBe(false);
  });
});
