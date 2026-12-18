import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarketEntryGlyph, marketEntryDotOf } from '../market/MarketEntryGlyph';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const GLYPH = read('market/MarketEntryGlyph.tsx');
const PANEL = read('panel.tsx');

describe('左栏「工作台模块市场」入口上的「有新版本」状态点', () => {
  it('★ 只在官方档画在图标上：自定义档仍由 PanelRow 的窄轨点 / 宽栏 Tag 负责', () => {
    expect(PANEL).toContain('useRuntimeSidebarEdition');
    expect(PANEL).toContain("hint={edition === 'official' ? hint : null}");
    expect(PANEL).toContain("publishPanelHint(MARKET_PANEL_ID, hint)");
    expect(GLYPH).toContain('<StateDot');
    expect(GLYPH).toContain('styles.dot');
    expect(GLYPH).toContain('data-market-badge={dot ?? undefined}');
    expect(PANEL).toContain('runInstalledRead');
    expect(PANEL).toContain('if (versions.modules !== null) return;');
  });

  it('★ 两档映射：warning → warning、danger → error；没有提示就不画点', () => {
    expect(marketEntryDotOf({ labelKey: 'panels.market.hasNew', tone: 'warning' })).toBe('warning');
    expect(marketEntryDotOf({ labelKey: 'panels.market.needsWorkbench', tone: 'danger' })).toBe('error');
    expect(marketEntryDotOf(null)).toBeNull();
  });

  it('★ 渲染：有提示时多一个点，没有就只剩图标', () => {
    const bare = renderToStaticMarkup(h(MarketEntryGlyph, { hint: null }));
    const dotted = renderToStaticMarkup(
      h(MarketEntryGlyph, { hint: { labelKey: 'panels.market.hasNew', tone: 'warning' } }),
    );
    expect(bare).not.toContain('_dot_');
    expect(dotted).toContain('_dot_');
    expect(bare).not.toContain('data-market-badge');
    expect(dotted).toContain('data-market-badge="warning"');
  });
});
