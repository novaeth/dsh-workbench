import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { expectBodyText } from '../lib/verify.js';

function market(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    await openMarketPanel(page);
    for (const text of texts) await expectBodyText(page, text, 10_000);
  };
}

export const MARKET_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'market-absent': { run: market('未安装', '安装') },
  'market-deps-missing': { run: market('缺依赖', '安装依赖') },
  'market-deps-newer': { run: market('依赖有新版本', '更新依赖') },
  'market-derived-lib-outdated': { run: market('依赖有新版本', '更新依赖') },
  'market-derived-lib': { run: market('已安装', '卸载') },
  'market-drift': { run: market('版本不一致', '重新安装', '工作台配置记录的是 1.1.12') },
  'market-installed-needs-workbench': { run: market('要求工作台 1.6.0，当前 1.5.6') },
  'market-missing-command-manual': { run: market('缺命令', '没有可执行命令', '复制给 agent') },
  'market-missing-command': { run: market('缺命令', '更新依赖') },
  'market-mount-failed-no-pkg': { run: market('启动失败', '查看输出', '重试') },
  'market-mount-failed': { run: market('启动失败', 'argocd1.1.10') },
  'market-new-version': { run: market('1.1.10 → 1.1.12', '有新版本', '更新') },
  'market-ok': { run: market('argocd1.1.10', '已安装', '卸载') },
  'market-optional-deps-newer': { run: market('cmdb1.1.14', '依赖有新版本', '更新依赖') },
  'market-optional-missing': { run: market('argocd1.1.10', '已安装') },
  'market-probing': { run: market('状态未知', '暂时读不到状态') },
  'market-refused-no-pkg': { run: market('未加载', '模块版本与工作台不匹配', '复制给 agent') },
  'market-refused': { run: market('未加载', '模块版本与工作台不匹配') },
  'market-released-installed': { run: market('已卸载', '1.1.8', '安装') },
  'market-released': { run: market('已卸载', '安装') },
  'market-unreadable': { run: market('还没有安装模块') },
  'market-unsupported': { run: market('不可用', '模块版本与工作台不匹配', '卸载') },
  'market-version-blocked': { run: market('1.1.10 → 1.2.0', '要求工作台 1.6', '这个版本需要先升级工作台') },
  'panel-manifests-failed': { run: market('无法读取安装清单', '模块清单没读出来') },

  'market-confirming': { run: market('正在确认是否已生效') },
  'market-interrupted': { run: market('上次操作中断，正在确认') },
  'market-legacy-journal': { run: market('argocd1.1.10', '已安装', '卸载') },
  'market-plugin-progress': { run: market('notes@acme/notes@1.0.0', '正在更新…') },
  'market-restart-required': { run: market('argocd1.1.10', '已安装') },
  'market-unconfirmed': { run: market('状态未知') },

  'market-read-http': {
    allowConsole: [/503/u],
    run: market('无法读取工作台数据', '看板可能不是最新的'),
  },
  'market-read-journal': { run: market('上次操作记录损坏，正在确认') },
  'market-read-offline': { run: market('无法读取工作台数据', '看板可能不是最新的') },
  'market-read-timeout': { run: market('无法读取工作台数据', '看板可能不是最新的') },

  'market-empty': { run: market('还没有安装模块', '创建模块') },
  'market-long-env': { run: market('DSH_WORKBENCH_SOMETHING_VERY_LONG_ENV_NAME_FOR_THE_MODULE') },
  'market-long-title': { run: market('一个名字特别特别长的模块用来验证省略号1.1.10') },
  'market-many': { run: market('崩溃的卡片1.1.10', '无看板模块1.1.10', 'argocd1.1.10') },
  'market-no-supply': { run: market('无看板模块0.1.2', '已安装', '卸载') },
  'market-plugin-alias': { run: market('inventoryacme-plugin-inventory@1.0.24', '更新') },
  'market-plugin-local': { run: market('my-local-plugin本地', '已安装', '卸载') },
  'market-transport-unreadable': {
    run: async (page) => {
      await openMarketPanel(page);
      await page.getByRole('tab', { name: '发现', exact: true }).click();
      await expectBodyText(page, '地址都不可读', 10_000);
      await expectBodyText(page, '两个传输都连不上');
    },
  },
  'market-busy': {
    run: async (page) => {
      await market('argocd', '未安装', '安装')(page);
      await page.getByRole('button', { name: '安装', exact: true }).first().click();
      await expectBodyText(page, '正在安装…', 10_000);
    },
  },
  'market-confirm': {
    run: async (page) => {
      await market('argocd1.1.10', '已安装', '卸载')(page);
      await page.getByRole('button', { name: '卸载 argocd', exact: true }).first().click();
      await expectBodyText(page, '卸载「argocd」？', 10_000);
      await expectBodyText(page, '我明白：卸载后如需再次使用，需要重新安装。');
    },
  },
  'market-failed': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: async (page) => {
      await market('argocd1.1.10', '已安装', '卸载')(page);
      await page.getByRole('button', { name: '卸载 argocd', exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: '卸载「argocd」？' });
      await dialog.getByRole('checkbox').check();
      await dialog.getByRole('button', { name: '卸载', exact: true }).click();
      await expectBodyText(page, '操作失败', 10_000);
    },
  },
  'market-long-error': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: async (page) => {
      await market('argocd1.1.10', '已安装', '卸载')(page);
      await page.getByRole('button', { name: '卸载 argocd', exact: true }).first().click();
      const dialog = page.getByRole('dialog', { name: '卸载「argocd」？' });
      await dialog.getByRole('checkbox').check();
      await dialog.getByRole('button', { name: '卸载', exact: true }).click();
      await expectBodyText(page, 'EPERM: operation not permitted', 10_000);
    },
  },
};
