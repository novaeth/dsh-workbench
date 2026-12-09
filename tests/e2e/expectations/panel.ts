import { expect, type Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openPanelConfig } from '../lib/assertions.js';
import { expectBodyText } from '../lib/verify.js';

async function dismissOverlays(page: Page): Promise<void> {
  const mask = page.locator('[role="presentation"] [class*="_mask_"]');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if ((await mask.count()) === 0) return;
    await page.keyboard.press('Escape');
    await mask.first().waitFor({ state: 'detached', timeout: 3_000 }).catch(() => undefined);
  }
}

function panelConfig(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    await openPanelConfig(page);
    for (const text of texts) await expectBodyText(page, text, 10_000);
  };
}

export const PANEL_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'panel-many-cards': {
    run: async (page) => {
      await expectBodyText(page, '第八个模块', 10_000);
      await expectBodyText(page, '进入详情');
    },
  },
  'panel-card-crash': {
    allowConsole: [/夹具：这张卡片故意渲染失败/u, /fixture-crash/u],
    run: async (page) => {
      await expectBodyText(page, '这个模块启动失败：fixture-crash', 10_000);
      await expectBodyText(page, '复制给 agent');
    },
  },
  'panel-step': {
    timeout: 90_000,
    run: async (page) => {
      await expectBodyText(page, '看板', 10_000);
      await expect(page.getByRole('button', { name: '进入详情', exact: true }).first()).toBeVisible();
      await dismissOverlays(page);
      await page.getByRole('button', { name: '进入详情', exact: true }).first().click({ timeout: 60_000 });
      await expect(page.getByRole('button', { name: '进入详情', exact: true })).toBeHidden({ timeout: 20_000 });
    },
  },
  'panel-manifests-reading': { run: async (page) => expectBodyText(page, '正在读取模块清单…', 10_000) },
  'panel-many': { run: panelConfig('argocd', 'cmdb', '演示看板') },
  'panel-long': { run: panelConfig('一个名字特别特别长的模块用来验证省略号') },
  'panel-busy': {
    run: async (page) => {
      await openPanelConfig(page);
      const toggle = page.getByRole('switch', { name: /cmdb · 在看板显示/u });
      await toggle.click();
      await expect(toggle).toBeDisabled();
    },
  },
  'panel-drag': {
    run: async (page) => {
      await openPanelConfig(page);
      await expect(page.getByRole('switch', { name: /cmdb · 在看板显示/u })).toBeVisible();
    },
  },
  'panel-plugins': {
    run: async (page) => {
      await openPanelConfig(page);
      await expect(page.getByRole('switch', { name: /inventory · 启用/u })).toBeChecked();
      await expect(page.getByRole('switch', { name: /notes · 停用/u })).not.toBeChecked();
    },
  },
};
