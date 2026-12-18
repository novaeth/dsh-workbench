import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MarketRow } from '../market-rows/market-row-types';
import {
  holdOf,
  pendingRowOf,
  marketFootVisible,
  pinnedRowOf,
  removingIdOf,
  withPinnedRow,
  type HeldRow,
  type Pending,
} from '../market-rows/market-view-text';

const row = (over: Partial<MarketRow> = {}): MarketRow => ({
  id: 'delivery',
  titleKey: 'delivery.cardTitle',
  state: 'outdated',
  canInstall: false,
  canUpdate: true,
  canUninstall: true,
  pkg: '@p/module-delivery',
  ...over,
});

const pending = (over: Partial<Pending> = {}): Pending => ({ id: 'delivery', action: 'update', ...over });

const clicked = row();
const flippedMidRun = row({ pkg: undefined, canUpdate: false, state: 'inactive' });

describe('点下去那一行：从点下去到真的安定，只有右边在变', () => {
  it('★ 跑到一半名单里没有它了（客户端半侧被摘掉）→ 照原样补回来', () => {
    const shown = withPinnedRow([row({ id: 'inventory' })], pinnedRowOf(pending({ row: clicked }), undefined));

    expect(shown.map((item) => item.id)).toEqual(['inventory', 'delivery']);
    expect(shown[1]).toBe(clicked);
  });

  it('★ 名单里还有它、但是另一份名单重算出来的 → 用点下去时那一份顶掉（pkg / canUpdate 不被换走）', () => {
    const shown = withPinnedRow([flippedMidRun], pinnedRowOf(pending({ row: clicked }), undefined));

    expect(shown[0]).toBe(clicked);
    expect(shown[0]?.pkg).toBe('@p/module-delivery');
    expect(shown[0]?.canUpdate).toBe(true);
  });

  it('★ 装完那一瞬间（名册还没回来）还是那一份；不再按时间丢', () => {
    const held: HeldRow = { id: 'delivery', row: clicked };

    expect(pinnedRowOf(null, held)).toBe(clicked);
  });

  it('★ 宿主说真换上了（applied）才留那一份；★ 说要重启（restart-required）当场不留', () => {
    expect(holdOf(pending({ row: clicked }), 'applied')).toEqual({ id: 'delivery', row: clicked });
    expect(holdOf(pending({ row: clicked }), 'restart-required')).toBeUndefined();
    expect(holdOf(pending({ row: clicked }), 'overridden')).toBeUndefined();
    expect(holdOf(pending({ row: clicked }), 'failed')).toBeUndefined();
    expect(holdOf(pending({ row: clicked }), undefined)).toBeUndefined();
    expect(holdOf(pending(), 'applied')).toBeUndefined();
    expect(holdOf(null, 'applied')).toBeUndefined();
  });

  it('不是那一行在跑 → 原样（重算出来的态照显示）', () => {
    const live = row({ id: 'inventory', state: 'inactive', hint: { key: 'panels.market.moduleRestartHint' } });
    const shown = withPinnedRow([live], pinnedRowOf(pending({ row: clicked }), undefined));

    expect(shown[0]).toBe(live);
    expect(shown[0]?.state).toBe('inactive');
    expect(shown[0]?.hint).toEqual({ key: 'panels.market.moduleRestartHint' });
  });

  it('没记那一份（插件 / 工作台那几跳不记）→ 名单原样，只是换了份新数组', () => {
    const list = [row({ id: 'inventory' }), row({ id: 'issues' })];
    const shown = withPinnedRow(list, pinnedRowOf(pending({ row: undefined }), undefined));

    expect(shown).toEqual(list);
    expect(shown).not.toBe(list);
  });
});

describe('市场里那句"装好后到那个项目的面板页勾选它"', () => {
  it('★ 一个模块都没有（只有工作台自己那一行）→ 不摆这句话', () => {
    expect(marketFootVisible([], [])).toBe(false);
  });

  it('★ 有模块（装了或可装）→ 摆出来', () => {
    expect(marketFootVisible([row()], [])).toBe(true);
    expect(marketFootVisible([], [row({ id: 'inventory' })])).toBe(true);
  });
});

describe('卸载那一段的行：名字也用点下去时那一份', () => {
  it('★ 快照里有名字就照它渲染（模块的字典这会儿已经被撤走了）', () => {
    const pending: Pending = {
      id: 'delivery',
      action: 'remove-bundle',
      titleKey: 'delivery.cardTitle',
      label: 'Delivery',
      pkg: '@p/delivery',
      version: '0.9.0',
    };

    const row = pendingRowOf({ pending, removing: 'delivery', rows: [], names: new Map() });
    expect(row?.label).toBe('Delivery');
    expect(row?.titleKey).toBe('delivery.cardTitle');
  });

  it('没名字（老写法 / 插件那几跳）→ 用这一刻查到的那份，再没有就按 key 翻', () => {
    const pending: Pending = { id: 'delivery', action: 'remove-bundle', titleKey: 'delivery.cardTitle' };

    expect(pendingRowOf({ pending, removing: 'delivery', rows: [], names: new Map() })?.label).toBeUndefined();
    expect(
      pendingRowOf({
        pending,
        removing: 'delivery',
        rows: [],
        names: new Map([['delivery', '交付流水线']]),
      })?.label,
    ).toBe('交付流水线');
  });

  it('★ 连 key 都没有 → 退回单元 id，不摆包名', () => {
    const pending: Pending = { id: 'delivery', action: 'remove-bundle', pkg: '@p/delivery' };

    expect(pendingRowOf({ pending, removing: 'delivery', rows: [], names: new Map() })?.titleKey).toBe(
      'delivery',
    );
  });

  it('★ 卸载也占着那一行（否则写回就把行交回去，等读数那几秒会闪回「卸载」）', () => {
    expect(removingIdOf({ id: 'delivery', action: 'remove-bundle' }, null)).toBe('delivery');
    expect(removingIdOf({ id: 'delivery', action: 'uninstall' }, null)).toBe('delivery');
    expect(removingIdOf({ id: 'delivery', action: 'update' }, null)).toBeNull();
    expect(removingIdOf({ id: 'plugin:@p/x', action: 'uninstall-plugin' }, null)).toBeNull();
    expect(removingIdOf({ id: 'delivery', action: 'remove-bundle' }, { id: 'delivery' })).toBeNull();
  });
});

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('更新跑完那一格：落地归宿主 journal，面板不再自己算', () => {
  it('★ 显示只消费 MarketDisplayState，落地判定与确认都在宿主', () => {
    const view = read('market-sections/MarketView.tsx');
    const hold = read('market-state/market-settle-hold.ts');

    expect(view).toContain('useMarketDisplay(');
    expect(view).toContain('useMarketReadRequest(display');
    expect(view).not.toContain('marketLandedOf(');
    expect(hold).not.toContain('verifyMarketTarget(');
    expect(hold).not.toContain('watching');
  });

  it('★ 等读数期间不再有到点轮询或到点结论', () => {
    const hold = read('market-state/market-settle-hold.ts');
    const reload = read('../market/market/use-market-reload.ts');

    expect(hold).not.toContain('onChanged();');
    expect(hold).not.toContain('holdWindowMs');
    expect(reload).toMatch(/reloadVersions\(\);/);
  });
});
