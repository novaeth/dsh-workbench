import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { expectBodyText } from '../lib/verify.js';

function boot(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    for (const text of texts) await expectBodyText(page, text, 12_000);
  };
}

export const BOOT_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'boot-ready': { run: boot('工作台模块市场') },
};
