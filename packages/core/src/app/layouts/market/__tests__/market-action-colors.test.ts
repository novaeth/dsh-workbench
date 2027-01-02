import { describe, expect, it } from 'vitest';
import { MARKET_ACTION_SPECS, actionLabelKey, actionSpecOf, isHighlightAction } from '../market-state/market-action-spec';
import { marketActions } from '../market-rows/market-rows';
import type { MarketRow, MarketRowAction } from '../market-rows/market-row-types';
import { rowOf as baseRowOf } from './row-fixture';

function rowOf(overrides: Partial<Parameters<typeof baseRowOf>[0]>): MarketRow {
  return baseRowOf({ id: 'mcp', titleKey: 'mcp.title', state: 'installed', ...overrides });
}

describe('「更新」的颜色口径跟着文案走', () => {
  it('凡是文案写「更新」或「更新依赖」的动作都在更新色名单里', () => {
    const updateCopy = ['panels.market.update', 'panels.market.updateDeps'];
    for (const action of Object.keys(MARKET_ACTION_SPECS) as MarketRowAction[]) {
      if (updateCopy.includes(actionLabelKey(undefined, action))) {
        expect(isHighlightAction(action), action).toBe(true);
      }
    }
  });

  it('动作到写入口 verb 的映射和产品决策一致', () => {
    expect(actionSpecOf('install').copy.verb).toBe('install');
    expect(actionSpecOf('update').copy.verb).toBe('update-deps');
    expect(actionSpecOf('update-bundle').copy.verb).toBe('update');
    expect(actionSpecOf('install-version').copy.verb).toBe('update-version');
    expect(actionSpecOf('uninstall').copy.verb).toBe('remove');
    expect(actionSpecOf('update-dependency').copy.verb).toBe('update-deps');
    expect(actionSpecOf('migrate-workbench').copy.verb).toBe('migrate-workbench');
  });

  it('依赖行的「更新依赖」也是更新色，和主按钮同一种黄', () => {
    expect(actionLabelKey(undefined, 'update-dependency')).toBe('panels.market.updateDeps');
    expect(isHighlightAction('update-dependency')).toBe(true);
  });

  it('有新版本、但要走「装指定版本」的那一行：动作是 install-version，它必须带更新色', () => {
    const actions = marketActions(
      rowOf({
        canUpdate: true,
        canUninstall: true,
        moduleUpdate: { installed: '0.1.2', latest: '0.1.3' },
        market: {
          pkg: 'mcp',
          unit: 'mcp',
          version: '0.1.3',
          sourceId: 's1',
          sourceLabel: 's1',
          source: { type: 'git', url: 'https://host/org/repo.git', commit: 'a'.repeat(40), path: 'packages/mcp' },
        },
        pkg: 'mcp',
      }),
    );

    expect(actions).toContain('install-version');
    expect(actionLabelKey(undefined, 'install-version')).toBe('panels.market.update');
    expect(isHighlightAction('install-version')).toBe(true);
  });
});
