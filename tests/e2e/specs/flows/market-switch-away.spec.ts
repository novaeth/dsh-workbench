import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/index.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { copyFirst } from '../../lib/copy.js';
import { hostLabel } from '../../lib/host-label.js';
import { readCatalog } from '../../lib/scenes.js';
import { clickShown, dismissWelcome, toastHits, waitSettled, watchToast } from '../../lib/verify.js';

const scenes = readCatalog();
const TOAST = copyFirst('panels.market.toastUpdated').replace('{name}', 'cmdb');
const SELF_UPDATE_TOAST = copyFirst('panels.market.selfUpdatePendingRestart').replace('{host}', hostLabel());
async function switchAway(page: Page): Promise<void> {
  await dismissWelcome(page);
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
  await dismissWelcome(appPage);
  await openMarketPanel(appPage);
  await dismissWelcome(appPage);
  await watchToast(appPage, TOAST);

  await dismissWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: copyFirst('panels.market.update'), exact: true }).first());
  await expect(appPage.getByText('正在更新…').first()).toBeVisible({ timeout: 15_000 });

  await switchAway(appPage);
  expect(await waitSettled(appPage, 'fixture-cmdb', 90_000), '宿主没有在离开期间落定').toBe(true);

  await dismissWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: /工作台模块市场|模块市场/u }).first());
  const toast = appPage.getByText(TOAST);
  await expect(toast.first()).toBeVisible({ timeout: 15_000 });
  await expect(toast).toBeHidden({ timeout: 20_000 });
  await appPage.waitForTimeout(2_000);
  expect(await toastHits(appPage)).toBe(1);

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
  await dismissWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: copyFirst('panels.market.update'), exact: true }).first());
  await expect(appPage.getByRole('alert').filter({ hasText: SELF_UPDATE_TOAST }).first()).toBeVisible({ timeout: 20_000 });

  await switchAway(appPage);
  await dismissWelcome(appPage);
  await clickShown(appPage.getByRole('button', { name: /工作台模块市场|模块市场/u }).first());
  await appPage.waitForTimeout(1_200);
  expect(await appPage.getByRole('alert').filter({ hasText: SELF_UPDATE_TOAST }).count()).toBe(0);
});
