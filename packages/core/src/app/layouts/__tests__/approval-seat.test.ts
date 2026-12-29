import { describe, expect, it } from 'vitest';
import { APPROVAL_SCREENS } from '../approval-screens';
import { APPROVAL_SEATS } from '../approval-seat';

describe('审批座位表与画面加载对齐', () => {
  it('★ 每个画面都有座位，画面 id 一个不漏', () => {
    const ids = APPROVAL_SCREENS.map((screen) => screen.id).sort();
    expect(Object.keys(APPROVAL_SEATS).sort()).toEqual(ids);
  });

  it('★ 有 load 的画面都落到消费加载结果的座位；消费加载的座位都有画面在加载', () => {
    const loaded = new Set(['publish', 'market']);
    const loading = APPROVAL_SCREENS.filter((screen) => screen.load !== undefined).map((screen) => screen.id).sort();
    expect(loading).toEqual(['market', 'publish']);
    for (const screen of APPROVAL_SCREENS) {
      expect(loaded.has(APPROVAL_SEATS[screen.id]), screen.id).toBe(screen.load !== undefined);
    }
  });
});
