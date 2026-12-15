import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { clickShown, expectBodyText } from '../lib/verify.js';

function slow(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    await openMarketPanel(page);
    for (const text of texts) await expectBodyText(page, text, 10_000);
  };
}

export const SLOW_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'slow-install-working': { run: slow('正在安装…', '仍在进行，可能较慢') },
  'slow-live': {
    run: async (page) => {
      await slow('有新版本', '更新', 'jenkins', '卸载')(page);
      await page.clock.install();
      await clickShown(page.getByRole('listitem').filter({ hasText: 'cmdb' }).first().getByRole('button', { name: '更新', exact: true }));
      await page.clock.fastForward(16_000);
      await expectBodyText(page, '正在更新…', 10_000);
      await expectBodyText(page, '1.1.12', 15_000);
    },
  },
};
