import type { Page } from '@playwright/test';
import { test, expect } from '../../fixtures/index.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { copyFirst } from '../../lib/copy.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

async function switchWorldQuiet(page: Page, sceneId: string): Promise<void> {
  const result = await page.evaluate(async (scene) => {
    const response = await fetch('/workbench/api/__fixture/scene', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scene, quiet: true }),
    });
    return (await response.json()) as { ok?: unknown; error?: unknown };
  }, sceneId);
  if (result.ok !== true) throw new Error(`静默换世界失败：${JSON.stringify(result).slice(0, 300)}`);
}

async function stripOverlays(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const node of document.querySelectorAll('[aria-modal="true"]')) node.remove();
    const root = document.getElementById('root');
    if (root !== null) root.inert = false;
  });
}

async function clickThrough(page: Page, role: string, name: string): Promise<void> {
  await stripOverlays(page);
  const button = page.getByRole(role as 'button', { name, exact: true }).first();
  await button.waitFor({ state: 'attached', timeout: 15_000 });
  await button.evaluate((node) => (node as HTMLElement).click());
}

test('回归：冷启动首探未探通后自动补探（宿主恢复就自己好，「检查全部更新」仍可手动兜底）', async ({ setScene, appPage }) => {
  test.setTimeout(150_000);
  const probing = scenes.find((one) => one.id === 'market-probing');
  const ok = scenes.find((one) => one.id === 'market-ok');
  test.skip(probing === undefined || ok === undefined, '缺场景 market-probing / market-ok');
  if (probing === undefined || ok === undefined) return;

  await setScene(probing);
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  await expect(appPage.getByText('状态未知').first()).toBeVisible({ timeout: 15_000 });
  await expect(appPage.getByText('暂时读不到状态').first()).toBeVisible({ timeout: 15_000 });
  await test.info().attach('1-首探未探通-状态未知', {
    body: await appPage.screenshot(),
    contentType: 'image/png',
  });

  await switchWorldQuiet(appPage, ok.id);
  await expect(appPage.getByText('暂时读不到状态')).toHaveCount(0, { timeout: 20_000 });
  await expect(appPage.getByText('状态未知')).toHaveCount(0, { timeout: 20_000 });
  await expect(appPage.getByText('argocd').first()).toBeVisible();
  await test.info().attach('2-宿主恢复后自动补探-不再是状态未知', {
    body: await appPage.screenshot(),
    contentType: 'image/png',
  });

  await clickThrough(appPage, 'button', copyFirst('panels.market.checkAll'));
  await expect(appPage.getByRole('button', { name: '卸载 argocd', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(appPage.getByText('暂时读不到状态')).toHaveCount(0);
});
