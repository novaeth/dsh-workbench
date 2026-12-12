import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { stripOverlays } from '../lib/overlays.js';
import { expectBodyText } from '../lib/verify.js';

const recoverInstalled = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, 'argocd1.1.10', 20_000);
  await expectBodyText(page, '已安装', 20_000);
  await expectBodyText(page, '卸载', 20_000);
};

const manifestRetry = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  const panel = page.locator('#workbench-market-panel-installed');
  await expectBodyText(page, '无法读取安装清单', 20_000);
  await panel.getByRole('button', { name: '重试', exact: true }).first().evaluate((node) => (node as HTMLElement).click());
  await expectBodyText(page, 'argocd1.1.10', 20_000);
  await expectBodyText(page, '已安装', 20_000);
};

const allow503 = { allowConsole: [/503/u] } as const;

export const STATE_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'state-capability-failed-once': { ...allow503, run: recoverInstalled },
  'state-gate-preflight-failure': { ...allow503, run: (page) => expectBodyText(page, '工作台模块市场', 20_000) },
  'state-manifest-failed-once': { ...allow503, run: manifestRetry },
};
