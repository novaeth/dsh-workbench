import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');

const page = read('../panel.tsx');
const entry = read('../market/use-market-entry-scene.ts');
const view = read('../../rightbar/market-sections/MarketView.tsx');

describe('进市场页要不要补一次检查', () => {
  it('★ 判据认版本检查自己的时刻（上一回真去问过的那次），不是能力探针那个', () => {
    expect(page).toContain('checkedAt: moduleVersionsCheckedAt(versions)');
    expect(page).not.toMatch(/useMarketReload\(\{\s*checkedAt,/);
  });
});

describe('侧栏徽标与市场页是同一份行', () => {
  it('★ 入口与页面都从 marketSceneRowsOf 出行，不各算一份', () => {
    expect(page).toContain('useMarketEntryScene(units, t, titleOf)');
    expect(entry).toContain('marketSceneRowsOf(');
    expect(entry).toContain('useCapabilityMap(0)');
    expect(view).toContain('marketSceneRowsOf(');
  });

  it('★ 入口不再自己读宿主快照里的能力表', () => {
    expect(entry).not.toContain('facts.capabilities');
    expect(entry).not.toContain('useMarketSnapshot');
  });
});
