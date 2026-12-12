import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { stripOverlays } from '../lib/overlays.js';
import { copyFirst } from '../lib/copy.js';
import { expectBodyText } from '../lib/verify.js';

const action = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, copyFirst('panels.market.updating'), 20_000);
  await expectBodyText(page, '2/6', 10_000);
  await expectBodyText(page, copyFirst('panels.market.stage.execute'), 10_000);
};

const check = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  const checkAll = page.getByRole('button', { name: copyFirst('panels.market.checkAll'), exact: true });
  await page.waitForFunction(
    () => {
      const button = document.querySelector('button[aria-label="检查全部更新"]');
      return button !== null && !(button as HTMLButtonElement).disabled;
    },
    undefined,
    { timeout: 20_000 },
  );
  await checkAll.evaluate((node) => (node as HTMLElement).click());
  await expectBodyText(page, '正在检查 4/9', 15_000);
  await expectBodyText(page, '正在检查 3/7', 10_000);
};

const landing = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, copyFirst('panels.market.confirmingRestart'), 20_000);
  await expectBodyText(page, '第 2 次', 10_000);
};

export const MARKET_PROGRESS_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'market-progress-action': { run: action },
  'market-progress-check': { run: check },
  'market-progress-landing': { run: landing },
};
