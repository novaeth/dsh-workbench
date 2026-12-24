import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketDetail, openMarketPanel } from '../lib/assertions.js';
import { clickShown, expectBodyText } from '../lib/verify.js';

function market(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    await openMarketPanel(page);
    for (const text of texts) await expectBodyText(page, text, 10_000);
  };
}

export const MARKET_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'market-ok': { run: market('argocd1.1.10', '已安装') },
  'panel-manifests-failed': { run: market('无法读取安装清单', '已安装列表可能不完整') },

  'market-read-http': {
    allowConsole: [/503/u],
    run: market('无法读取工作台数据', '看板可能不是最新的'),
  },
  'market-read-offline': { run: market('无法读取工作台数据', '看板可能不是最新的') },
  'market-read-timeout': { run: market('无法读取工作台数据', '看板可能不是最新的') },

  'market-busy': {
    run: async (page) => {
      await market('argocd', '未安装', '安装')(page);
      await clickShown(page.getByRole('button', { name: '安装', exact: true }).first());
      await expectBodyText(page, '正在安装…', 10_000);
    },
  },
  'market-failed': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: async (page) => {
      await market('argocd1.1.10', '已安装')(page);
      await openMarketDetail(page, 'argocd');
      await clickShown(page.getByRole('button', { name: '卸载 argocd', exact: true }).first());
      const dialog = page.getByRole('dialog', { name: '卸载「argocd」？' });
      await dialog.getByRole('checkbox').check();
      await clickShown(dialog.getByRole('button', { name: '卸载', exact: true }));
      await expectBodyText(page, '操作失败', 10_000);
    },
  },
  'market-transport-unreadable': {
    run: async (page) => {
      await openMarketPanel(page);
      await clickShown(page.getByRole('tab', { name: '发现', exact: true }));
      await expectBodyText(page, '地址都不可读', 10_000);
      await expectBodyText(page, '两个传输都连不上');
    },
  },
  'market-long-error': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: async (page) => {
      await market('argocd1.1.10', '已安装')(page);
      await openMarketDetail(page, 'argocd');
      await clickShown(page.getByRole('button', { name: '卸载 argocd', exact: true }).first());
      const dialog = page.getByRole('dialog', { name: '卸载「argocd」？' });
      await dialog.getByRole('checkbox').check();
      await clickShown(dialog.getByRole('button', { name: '卸载', exact: true }));
      await expectBodyText(page, 'EPERM: operation not permitted', 10_000);
    },
  },
};
