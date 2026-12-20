import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/index.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { copyFirst } from '../../lib/copy.js';
import { hostLabel } from '../../lib/host-label.js';
import { readCatalog } from '../../lib/scenes.js';
import { clickShown } from '../../lib/verify.js';

const scenes = readCatalog();
const TOAST = copyFirst('panels.market.toastUpdated').replace('{name}', 'cmdb');
const SELF_UPDATE_TOAST = copyFirst('panels.market.selfUpdatePendingRestart').replace('{host}', hostLabel());
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled', 'overridden', 'unconfirmed']);

interface JournalEntry {
  readonly target?: string;
  readonly status?: string;
}

async function closeWelcome(page: Page): Promise<void> {
  const modal = page.locator('[aria-modal="true"]').filter({ hasText: '开始使用' }).first();
  if (!(await modal.isVisible().catch(() => false))) return;
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(300);
  if (!(await modal.isVisible().catch(() => false))) return;
  const close = modal.locator('button[aria-label*="关闭"], button[aria-label*="Close"]').first();
  if ((await close.count()) > 0) {
    await close.evaluate((node) => (node as HTMLElement).click()).catch(() => undefined);
    return;
  }
  await modal.locator('button').first().evaluate((node) => (node as HTMLElement).click()).catch(() => undefined);
}

async function hostSettled(page: Page, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const entries = await page.evaluate(async (): Promise<JournalEntry[] | null> => {
      const response = await fetch('/workbench/api/panels/market/journal');
      if (!response.ok) return null;
      const payload = (await response.json()) as { activity?: JournalEntry[] };
      return payload.activity ?? [];
    });
    const settled =
      entries !== null &&
      entries.some((entry) => (entry.target ?? '').includes('fixture-cmdb') && TERMINAL.has(entry.status ?? ''));
    if (settled) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

async function watchToast(page: Page, text: string): Promise<void> {
  await page.evaluate((wanted) => {
    const store = globalThis as unknown as { __wbToastHits?: number };
    store.__wbToastHits = 0;
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof HTMLElement && (node.textContent ?? '').trim() === wanted) {
            store.__wbToastHits = (store.__wbToastHits ?? 0) + 1;
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }, text);
}

async function switchAway(page: Page): Promise<void> {
  await closeWelcome(page);
  const candidates = [
    page.locator('button:visible', { hasText: /新会话/u }).first(),
    page.getByText('新会话', { exact: true }).first(),
  ];
  for (const candidate of candidates) {
    if ((await candidate.count()) === 0) continue;
    if (!(await candidate.isVisible().catch(() => false))) continue;
    await candidate.evaluate((node) => (node as HTMLElement).click()).catch(() => undefined);
    await page.waitForTimeout(600);
    if ((await page.locator('[data-detail]').count()) === 0) return;
  }
  await expect(page.locator('[data-detail]')).toHaveCount(0, { timeout: 10_000 });
}

test('市场更新在跑时切走，回来只提示一次并显示新版本', async ({ setScene, appPage }) => {
  test.setTimeout(150_000);
  const scene = scenes.find((one) => one.id === 'audit-poll-abort');
  test.skip(scene === undefined, '缺场景 audit-poll-abort');
  if (scene === undefined) return;

  await setScene(scene);
  await closeWelcome(appPage);
  await openMarketPanel(appPage);
  await closeWelcome(appPage);
  await watchToast(appPage, TOAST);

  await closeWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: copyFirst('panels.market.update'), exact: true }).first());
  await expect(appPage.getByText('正在更新…').first()).toBeVisible({ timeout: 15_000 });

  await switchAway(appPage);
  expect(await hostSettled(appPage, 90_000), '宿主没有在离开期间落定').toBe(true);

  await closeWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: /工作台模块市场|模块市场/u }).first());
  const toast = appPage.getByText(TOAST);
  await expect(toast.first()).toBeVisible({ timeout: 15_000 });
  await expect(toast).toBeHidden({ timeout: 20_000 });
  await appPage.waitForTimeout(2_000);
  expect(await appPage.evaluate(() => (globalThis as unknown as { __wbToastHits?: number }).__wbToastHits ?? 0)).toBe(1);

  await expect(appPage.getByText('1.1.12').first()).toBeVisible({ timeout: 20_000 });
  await expect(appPage.getByText('操作失败')).toHaveCount(0);
});

test('自更新 toast 已经弹过：切走再回来不重播', async ({ setScene, appPage }) => {
  test.setTimeout(120_000);
  const scene = scenes.find((one) => one.id === 'audit-self-update-swap');
  test.skip(scene === undefined, '缺场景 audit-self-update-swap');
  if (scene === undefined) return;

  await setScene(scene);
  await openMarketPanel(appPage);
  await closeWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: copyFirst('panels.market.update'), exact: true }).first());
  await expect(appPage.getByRole('alert').filter({ hasText: SELF_UPDATE_TOAST }).first()).toBeVisible({ timeout: 20_000 });

  await switchAway(appPage);
  await closeWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: /工作台模块市场|模块市场/u }).first());
  await appPage.waitForTimeout(1_200);
  expect(await appPage.getByRole('alert').filter({ hasText: SELF_UPDATE_TOAST }).count()).toBe(0);
});
