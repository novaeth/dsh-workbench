import { afterEach, describe, expect, it } from 'vitest';
import {
  createMarketTabRuntime,
  installMarketTabRuntime,
  marketTabValue,
  setMarketTab,
  subscribeMarketTab,
} from '../market/market-tab';

afterEach(() => {
  installMarketTabRuntime(createMarketTabRuntime());
});

describe('市场页的 tab：和 dsh 插件页一样，切走再回来停在原来那一格', () => {
  it('★ 最后一个订阅者撤掉（面板卸载）也不回到「已安装」', () => {
    const off = subscribeMarketTab(() => {});
    setMarketTab('discover');
    off();

    expect(marketTabValue()).toBe('discover');
  });

  it('换一格通知一次；同一格再设不通知', () => {
    let hits = 0;
    const off = subscribeMarketTab(() => (hits += 1));

    setMarketTab('discover');
    setMarketTab('discover');
    expect(hits).toBe(1);

    setMarketTab('installed');
    expect(hits).toBe(2);

    off();
  });

  it('换一份新现场回到「已安装」', () => {
    setMarketTab('discover');
    installMarketTabRuntime(createMarketTabRuntime());
    expect(marketTabValue()).toBe('installed');
  });
});
