import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { clickShown, expectBodyText } from '../lib/verify.js';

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
  'workbench-self-update-failed': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: async (page) => {
      await workbench('工作台1.5.6 → 1.5.7', '有新版本', '更新')(page);
      await clickShown(page.getByRole('button', { name: '更新', exact: true }).first());
      await expectBodyText(page, '更新失败', 10_000);
    },
  },
};
