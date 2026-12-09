import { expect, type Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';

function marketRow(page: Page) {
  return page.locator('button[aria-label^="工作台模块市场"]').first();
}

function footerEntry(page: Page) {
  return page.getByRole('button', { name: /工作台任务/u });
}

async function onCustom(page: Page): Promise<boolean> {
  return page.evaluate(() => document.querySelector('.wb-root') !== null);
}

async function rowHtml(page: Page): Promise<string> {
  return (await marketRow(page).evaluate((el) => el.outerHTML)).slice(0, 320);
}

async function snapshotProbe(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const read = async (path: string, limit: number): Promise<string> => {
      try {
        const response = await fetch(path, { headers: { accept: 'application/json' } });
        const text = await response.text();
        return `${path} → ${String(response.status)}：${text.slice(0, limit)}`;
      } catch (error) {
        return `${path} → 读不到：${String(error).slice(0, 80)}`;
      }
    };
    return [
      await read('/workbench/api/panels/market/snapshot', 1_500),
      await read('/workbench/api/capability', 200),
      await read('/workbench/api/unit-manifests', 200),
      await read('/workbench/api/module-versions', 800),
      await read('/workbench/api/panels/market-installed', 800),
    ].join(' | ');
  });
}

async function expectBadge(page: Page): Promise<void> {
  const row = marketRow(page);
  await expect(row).toBeVisible();
  if (await onCustom(page)) {
    await expect(row, '自定义档宽栏应该在行尾显示「有新版本」').toContainText('有新版本');
    return;
  }
  await expect(
    row.locator('[data-market-badge]'),
    `官方档入口图标上应该有「有新版本」点；入口 HTML：${await rowHtml(page)}；${await snapshotProbe(page)}`,
  ).toHaveCount(1, {
    timeout: 30_000,
  });
}

async function expectNoBadge(page: Page): Promise<void> {
  const row = marketRow(page);
  await expect(row).toBeVisible();
  await expect(row, '这一档不该在行尾显示「有新版本」').not.toContainText('有新版本');
  await expect(row.locator('[data-market-badge]'), `这一档入口图标上不该有点；入口 HTML：${await rowHtml(page)}`).toHaveCount(0);
}

export const EDITION_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'edition-footer-and-badge': {
    timeout: 60_000,
    run: async (page) => {
      await expect(footerEntry(page).first()).toBeVisible();
      await expectBadge(page);
    },
  },
  'edition-footer-only': {
    timeout: 60_000,
    run: async (page) => {
      await expect(footerEntry(page).first()).toBeVisible();
      await expectNoBadge(page);
    },
  },
  'edition-badge-only': {
    timeout: 60_000,
    run: async (page) => {
      await expectBadge(page);
      await expect(footerEntry(page)).toHaveCount(0);
    },
  },
  'edition-quiet': {
    timeout: 60_000,
    run: async (page) => {
      await expectNoBadge(page);
      await expect(footerEntry(page)).toHaveCount(0);
    },
  },
};
