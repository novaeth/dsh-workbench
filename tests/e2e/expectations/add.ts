import { expect, type Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openAddDialog, openMarketPanel } from '../lib/assertions.js';
import { copyFirst } from '../lib/copy.js';
import { addCheck, clickShown, expectBodyText } from '../lib/verify.js';

const MARKET_NAV = /工作台模块市场|模块市场/u;
const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled', 'overridden', 'unconfirmed']);
const LATE_TOAST = '可在「安装任务」里看结果';

async function switchAway(page: Page): Promise<void> {
  const next = page.locator('button:visible', { hasText: /新会话/u }).first();
  await next.evaluate((node) => (node as HTMLElement).click());
  await expect(page.locator('[data-detail]')).toHaveCount(0, { timeout: 10_000 });
}

async function watchLateToast(page: Page): Promise<void> {
  await page.evaluate((hint) => {
    const store = globalThis as unknown as { __wbLateToastHits?: number };
    store.__wbLateToastHits = 0;
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if ((node.textContent ?? '').includes(hint)) store.__wbLateToastHits = (store.__wbLateToastHits ?? 0) + 1;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }, LATE_TOAST);
}

async function lateToastHits(page: Page): Promise<number> {
  return page.evaluate(() => (globalThis as unknown as { __wbLateToastHits?: number }).__wbLateToastHits ?? 0);
}

async function waitSettled(page: Page, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const entries = await page.evaluate(async () => {
      const response = await fetch('/workbench/api/panels/market/journal');
      if (!response.ok) return null;
      const payload = (await response.json()) as { activity?: Array<{ target?: string; status?: string }> };
      return payload.activity ?? [];
    });
    const settled =
      entries !== null &&
      entries.some(
        (entry) => (entry.target ?? '').includes('fixture-hello') && TERMINAL_STATUSES.has(entry.status ?? ''),
      );
    if (settled) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

async function backToMarket(page: Page): Promise<void> {
  const nav = page.getByRole('button', { name: MARKET_NAV }).first();
  await nav.waitFor({ state: 'attached', timeout: 15_000 });
  await nav.evaluate((node) => (node as HTMLElement).click());
  await page.waitForTimeout(300);
}

async function slowAddInstall(page: Page): Promise<void> {
  await openMarketPanel(page);
  await openAddDialog(page);
  const dialog = page.getByRole('dialog').filter({ hasText: copyFirst('panels.market.add.title') }).first();
  await dialog.getByPlaceholder(copyFirst('panels.market.add.specPlaceholder')).first().fill('@acme/module-hello');
  const run = page.getByRole('button', { name: copyFirst('panels.market.add.run'), exact: true }).first();
  await clickShown(run);
  await expectBodyText(page, '版本 1.0.0');
  await page.waitForTimeout(100);
  await clickShown(run);
  await expectBodyText(page, '模块安装中…');
  await expectBodyText(page, copyFirst('panels.market.add.viewTask'));
  await watchLateToast(page);
  await switchAway(page);
  expect(await waitSettled(page, 90_000), '宿主没有在切走期间落定').toBe(true);
  await backToMarket(page);
  await expectBodyText(page, copyFirst('panels.market.add.viewTask'), 15_000);
  await expect(page.getByText(LATE_TOAST).first()).toBeVisible({ timeout: 15_000 });
  await clickShown(page.getByRole('button', { name: copyFirst('panels.market.add.viewTask') }).first());
  await expectBodyText(page, '重启后生效', 15_000);
  await clickShown(page.getByRole('button', { name: copyFirst('panels.market.add.close'), exact: true }).first());
  await expect(
    page.getByRole('button', { name: copyFirst('panels.market.add.open'), exact: true }).first(),
  ).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(2_500);
  expect(await lateToastHits(page)).toBe(1);
}

export const ADD_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'add-installing': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装中…',
        cancel: true,
        cancelText: '正在取消…',
        done: '正在取消…',
      }),
  },
  'add-needs-approval': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '安装脚本需要批准',
        done: '允许并安装',
      }),
  },
  'add-failed-registry': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装失败',
        done: '来源里没有这个包',
      }),
  },
  'add-failed-pnpm': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装失败',
        done: '命令执行出错',
      }),
  },
  'add-failed-host': {
    allowConsole: [/Failed to load resource: the server responded with a status of 500/u],
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '模块安装失败',
        done: '夹具失败',
      }),
  },
  'add-done-applied': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '已生效。',
        done: '模块已安装',
      }),
  },
  'add-done-plugin': {
    run: (page) =>
      addCheck(page, {
        spec: 'acme-plugin-inventory',
        check: '插件名：inventory',
        install: true,
        installText: '这个包不是工作台模块',
        done: '模块已安装',
      }),
  },
  'add-done-restart': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '安装完成，重启后生效。',
        done: '模块已安装',
      }),
  },
  'add-not-a-module': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '这个包不是工作台模块',
        remove: true,
        done: '模块已移除',
      }),
  },
  'add-cancelled': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '已取消',
        done: '已取消',
      }),
  },
  'audit-slow-add-install': { run: slowAddInstall, timeout: 120_000 },
  'add-removed': {
    run: (page) =>
      addCheck(page, {
        check: '版本 0.1.2',
        install: true,
        installText: '这个包不是工作台模块',
        remove: true,
        done: '模块已移除',
      }),
  },
};
