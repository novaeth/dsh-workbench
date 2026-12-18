import { describe, expect, it } from 'vitest';
import { planSidebarEdition } from '../edition-plan';
import { marketEntryDotOf } from '../../market/market/MarketEntryGlyph';

describe('官方与自定义场景迁到单测', () => {
  it('★ 自定义档：注册我们的左栏；有新版本就点一个 warning 点（原 edition-footer-and-badge）', () => {
    expect(planSidebarEdition({ preferred: 'custom', officialPresent: false })).toBe('register-own');
    expect(marketEntryDotOf({ labelKey: 'panels.market.hasNew', tone: 'warning' })).toBe('warning');
  });

  it('★ 自定义档、没有新版本：只有左栏入口，不点（原 edition-footer-only）', () => {
    expect(planSidebarEdition({ preferred: 'custom', officialPresent: false })).toBe('register-own');
    expect(marketEntryDotOf(null)).toBeNull();
  });

  it('★ 官方档、有新版本：不抢座位，只点入口（原 edition-badge-only）', () => {
    expect(planSidebarEdition({ preferred: 'official', officialPresent: true })).toBe('keep-official');
    expect(marketEntryDotOf({ labelKey: 'panels.market.hasProblem', tone: 'danger' })).toBe('error');
  });

  it('★ 官方档、没有新版本：安静（原 edition-quiet）', () => {
    expect(planSidebarEdition({ preferred: 'official', officialPresent: true })).toBe('keep-official');
    expect(marketEntryDotOf(null)).toBeNull();
  });
});
