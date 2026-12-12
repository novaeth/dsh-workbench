import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { stripOverlays } from '../lib/overlays.js';
import { copyFirst } from '../lib/copy.js';
import { expectBodyText } from '../lib/verify.js';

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
  await expectBodyText(page, '正在检查 0/5', 15_000);
  await expectBodyText(page, '正在检查 0/2', 10_000);
};

export const MARKET_PROGRESS_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'market-progress-check': { run: check },
};
