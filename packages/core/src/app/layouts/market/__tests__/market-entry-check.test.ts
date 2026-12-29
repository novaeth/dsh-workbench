import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');

const page = read('../panel.tsx');
const scene = read('../market/market-scene.ts');
const view = read('../../rightbar/market-sections/MarketView.tsx');

describe('进市场页要不要补一次检查', () => {
  it('★ 判据认版本检查自己的时刻（上一回真去问过的那次），不是能力探针那个', () => {
    expect(page).toContain('checkedAt: moduleVersionsCheckedAt(versions)');
    expect(page).not.toMatch(/useMarketReload\(\{\s*checkedAt,/);
  });
});

describe('侧栏徽标与市场页是同一份行', () => {
  it('★ 入口、页面与看板都从 marketSceneOf 出行，不各算一份', () => {
    expect(page).toContain('useMarketEntryScene(units, manifestReads, t, titleOf)');
    expect(scene).toContain('marketSceneRowsOf(');
    expect(scene).toContain('useCapabilityMap(0)');
    expect(scene).toContain('marketUnitUsableOf(');
    expect(view).toContain('useMarketScene(');
    expect(view).not.toContain('marketSceneRowsOf(');
  });

  it('★ 入口不再自己读宿主快照里的能力表', () => {
    expect(scene).not.toContain('facts.capabilities');
    expect(page).not.toContain('useMarketSnapshot(0)');
  });

  it('★ 最终显示行只在投影里拼一次，入口与市场页只传行来源', () => {
    expect(scene).not.toContain('displayRows');
    expect(scene).toContain('rows: scene.rows');
    expect(scene).toContain('self,');
    expect(scene).toContain('installedList: scene.installedList');
    expect(scene).toContain('pluginList: pluginRead.rows');
    expect(page).toContain('display.marketRows.length');
  });

  it('★ 看板的可用性视图与市场显示同一套口径', () => {
    const rightbar = read('../../rightbar/shell/Rightbar.tsx');
    expect(rightbar).toContain('marketUnitUsableOf(capabilities)');
    expect(rightbar).not.toContain('useMarketDisplay({ rows: [], shared: [] })');
  });
});
