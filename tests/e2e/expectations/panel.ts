import { expect, type Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { dismissOnboarding, openPanelConfig } from '../lib/assertions.js';
import { stripOverlays } from '../lib/overlays.js';
import { clickShown, expectBodyText } from '../lib/verify.js';

async function dismissOverlays(page: Page): Promise<void> {
  await dismissOnboarding(page).catch(() => undefined);
  await stripOverlays(page);
}

export const PANEL_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'panel-busy': {
    run: async (page) => {
      await openPanelConfig(page);
      const toggle = page.getByRole('switch', { name: /cmdb · 在看板显示/u });
      await toggle.evaluate((node) => (node as HTMLElement).click());
      await expect(toggle).toBeDisabled();
    },
  },
  'panel-many-cards': {
    run: async (page) => {
      await expectBodyText(page, '第八个模块', 10_000);
      await expectBodyText(page, '进入详情');
    },
  },
  'panel-manifests-reading': { run: async (page) => expectBodyText(page, '正在读取安装清单…', 10_000) },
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
      await clickShown(page.getByRole('button', { name: '进入详情', exact: true }).first(), 60_000);
      await expect(page.getByRole('button', { name: '进入详情', exact: true })).toBeHidden({ timeout: 20_000 });
    },
  },
};
