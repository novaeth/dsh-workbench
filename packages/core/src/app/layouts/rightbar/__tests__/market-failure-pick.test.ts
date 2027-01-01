import { describe, expect, it } from 'vitest';
import { failureForId, localBuildApproval } from '../../market/failure/market-failure-pick';
import type { MarketDisplayState } from '../../market/market-rows/market-display';
import type { MarketFailure } from '../../market/market-rows/market-row-types';

function failureOf(over: Partial<MarketFailure> = {}): MarketFailure {
  return { id: 'cmdb', message: 'write failed', ...over } as MarketFailure;
}

function displayWith(failures: readonly MarketFailure[]): MarketDisplayState {
  return { failures } as MarketDisplayState;
}

describe('失败卡取哪一张', () => {
  it('带待批准构建的本地卡优先于同一行的 journal 失败', () => {
    const local = failureOf({ pendingBuilds: ['esbuild'], action: 'update-bundle' });
    const shown = failureForId(displayWith([failureOf()]), local, 'cmdb');
    expect(shown).toBe(local);
  });

  it('★ 本地自带模型（工作台自更新卡）优先，不被 journal 的通用卡顶掉', () => {
    const local = failureOf({ id: 'workbench:self', card: { title: '更新失败' } as never });
    const shown = failureForId(
      displayWith([failureOf({ id: 'workbench:self', code: 'write-failed', message: 'incompatible' })]),
      local,
      'workbench:self',
    );
    expect(shown).toBe(local);
  });

  it('其余情况以 display 的结论为准', () => {
    const fromDisplay = failureOf({ message: 'journal 里的失败' });
    const local = failureOf({ message: '本地同一行的失败' });
    expect(failureForId(displayWith([fromDisplay]), local, 'cmdb')).toBe(fromDisplay);
  });

  it('display 里只有别的行的失败时，本行的本地卡照常显示', () => {
    const local = failureOf({ message: 'network' });
    expect(failureForId(displayWith([failureOf({ id: 'other' })]), local, 'cmdb')).toBe(local);
  });

  it('display 没有这一行时才退回本地卡', () => {
    const local = failureOf();
    expect(failureForId(displayWith([]), local, 'cmdb')).toBe(local);
    expect(failureForId(undefined, local, 'cmdb')).toBe(local);
    expect(failureForId(undefined, local, 'other')).toBeNull();
  });

  it('只有带待批准构建的本地卡算批准卡', () => {
    expect(localBuildApproval(failureOf())).toBeNull();
    expect(localBuildApproval(null)).toBeNull();
    const builds = failureOf({ pendingBuilds: ['esbuild'] });
    expect(localBuildApproval(builds)).toBe(builds);
  });
});
