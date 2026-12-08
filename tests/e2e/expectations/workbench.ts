import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { expectBodyText } from '../lib/verify.js';

function workbench(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    await openMarketPanel(page);
    for (const text of texts) await expectBodyText(page, text, 10_000);
  };
}

export const WORKBENCH_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'workbench-broken': {
    run: workbench('工作台的安装已损坏', '无法读取它的安装信息', 'dsh plugin add @dsh-workbench/core@1.5.6'),
  },
  'workbench-reinstall-failed': {
    run: workbench('依赖自动安装连续失败', '更新已完成，依赖没有重新安装'),
  },
  'workbench-self-update-failed': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: async (page) => {
      await workbench('工作台1.5.6 → 1.5.7', '有新版本', '更新')(page);
      await expect(
        page.getByRole('button', { name: '工作台模块市场（有新版本）', exact: true }),
      ).toBeVisible({ timeout: 10_000 });
      await page.getByRole('button', { name: '更新', exact: true }).first().click();
      await expectBodyText(page, '更新失败', 10_000);
    },
  },
  'market-disk-older': { run: workbench('重启会回退', '请先更新再重启') },
  'market-migration': { run: workbench('旧数据待迁移', '迁移旧数据') },
  'market-restart-pending': { run: workbench('重启后生效') },
};
