import { describe, expect, it } from 'vitest';
import { rowRulesOf, type MarketRowFacts } from '../market-rows/market-row-rules';

function facts(overrides: Partial<MarketRowFacts>): MarketRowFacts {
  return {
    installed: '1.0.0',
    latest: undefined,
    declared: undefined,
    drifted: false,
    local: false,
    updateOffered: false,
    askAgent: false,
    ...overrides,
  };
}

describe('rowRulesOf', () => {
  it('没漂移、没新版：什么都不给', () => {
    expect(rowRulesOf(facts({}))).toEqual({ drifted: false, canUpdate: false });
  });

  it('★ 漂移四件套：note / stateKey / level / reinstall 一起给', () => {
    const rules = rowRulesOf(
      facts({ declared: '0.9.0', drifted: true, pkg: '@a/kit', updateOffered: false }),
    );
    expect(rules.drifted).toBe(true);
    expect(rules.drift).toEqual({
      note: {
        key: 'panels.market.configDriftedNote',
        params: { declared: '0.9.0', installed: '1.0.0' },
        tone: 'alert',
      },
      stateKey: 'panels.market.pluginVersionMismatch',
      level: 'attention',
      reinstall: '@a/kit@0.9.0',
    });
  });

  it('漂移但拿不到包名：reinstall 不给，其余三件照给', () => {
    const rules = rowRulesOf(facts({ declared: '0.9.0', drifted: true, updateOffered: true }));
    expect(rules.drift).toBeDefined();
    expect(rules.drift?.reinstall).toBeUndefined();
    expect(rules.drift?.stateKey).toBe('panels.market.pluginVersionMismatch');
    expect(rules.canUpdate).toBe(true);
  });

  it('drifted 为真但没声明版本：不算漂移', () => {
    expect(rowRulesOf(facts({ drifted: true })).drifted).toBe(false);
  });

  it('有新版：moduleUpdate 给齐，canUpdate 被挡住', () => {
    const rules = rowRulesOf(
      facts({
        latest: '1.1.0',
        updatePkg: '@a/kit',
        spec: '^1.0.0',
        registry: 'npm',
        updateOffered: true,
      }),
    );
    expect(rules.moduleUpdate).toEqual({
      installed: '1.0.0',
      latest: '1.1.0',
      pkg: '@a/kit',
      spec: '^1.0.0',
      registry: 'npm',
    });
    expect(rules.canUpdate).toBe(false);
  });

  it('moduleUpdate 的包名用 updatePkg，漂移重装包名用 pkg，两者互不串', () => {
    const rules = rowRulesOf(
      facts({
        latest: '1.1.0',
        declared: '0.9.0',
        drifted: true,
        pkg: '@a/kit',
        updatePkg: undefined,
        updateOffered: true,
      }),
    );
    expect(rules.moduleUpdate?.pkg).toBeUndefined();
    expect(rules.drift?.reinstall).toBe('@a/kit@0.9.0');
  });

  it('installed 与 latest 相同：不算新版', () => {
    const rules = rowRulesOf(facts({ latest: '1.0.0', updateOffered: true }));
    expect(rules.moduleUpdate).toBeUndefined();
    expect(rules.canUpdate).toBe(true);
  });

  it('updateOffered × 遮挡条件：有漂移重装、有新版的 moduleUpdate 或 askAgent 都不给 canUpdate', () => {
    expect(rowRulesOf(facts({ updateOffered: true })).canUpdate).toBe(true);
    expect(rowRulesOf(facts({ updateOffered: false })).canUpdate).toBe(false);
    expect(rowRulesOf(facts({ updateOffered: true, askAgent: true })).canUpdate).toBe(false);
    expect(
      rowRulesOf(facts({ updateOffered: true, latest: '1.1.0', updatePkg: '@a/kit' })).canUpdate,
    ).toBe(false);
    expect(
      rowRulesOf(facts({ updateOffered: true, declared: '0.9.0', drifted: true, pkg: '@a/kit' }))
        .canUpdate,
    ).toBe(false);
  });
});