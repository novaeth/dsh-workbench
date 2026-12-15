import { expect, type Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openAddDialog, openMarketPanel } from '../lib/assertions.js';
import { copyFirst } from '../lib/copy.js';
import { stripOverlays } from '../lib/overlays.js';
import { clickShown, expectBodyNotText, expectBodyText } from '../lib/verify.js';

async function retryEnabled(page: Page): Promise<boolean> {
  const retries = page.getByRole('button', { name: copyFirst('panels.market.retry'), exact: true });
  const count = await retries.count();
  for (let index = 0; index < count; index += 1) {
    if (await retries.nth(index).isEnabled()) return true;
  }
  return false;
}

const capabilityDown = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, copyFirst('panels.market.problem.capabilityTitle'), 25_000);
  await expect.poll(() => retryEnabled(page), { timeout: 10_000 }).toBe(true);
};

const manifestsHang = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, copyFirst('panels.market.problem.manifestsTimeoutTitle'), 40_000);
  await expectBodyNotText(page, '正在读取模块清单');
  await expect.poll(() => retryEnabled(page), { timeout: 10_000 }).toBe(true);
};

const versionsFail = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, copyFirst('panels.market.problem.versionsTitle'), 20_000);
  await expectBodyNotText(page, copyFirst('panels.market.problem.listTitle'));
  const status = await page.evaluate(async () => {
    const response = await fetch('/workbench/api/unit-manifests');
    return response.status;
  });
  expect(status, '清单本身是好的，不应被归因').toBe(200);
};

const pluginsFail = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, copyFirst('panels.market.problem.pluginsTitle'), 20_000);
  await expectBodyText(page, '已安装的插件', 10_000);
  await expect.poll(() => retryEnabled(page), { timeout: 10_000 }).toBe(true);
};

const detailDeps = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, '状态未知', 15_000);
  await page.locator('#workbench-market-panel-installed').getByText('argocd', { exact: false }).first().evaluate((node) => (node as HTMLElement).click());
  await expectBodyText(page, copyFirst('panels.market.detailDepsUnknown'), 10_000);
  await expectBodyNotText(page, copyFirst('panels.market.detailDepsEmpty'));
};

const discoverReady = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  const discover = page.getByRole('tab', { name: '发现', exact: true });
  await clickShown(discover);
  await expect(discover).toHaveAttribute('aria-selected', 'true');
  await expectBodyText(page, 'argocd（发现页）', 15_000);
  await expectBodyText(page, '夹具市场', 20_000);
};

const addInspectHang = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await openAddDialog(page);
  const dialog = page.getByRole('dialog').filter({ hasText: copyFirst('panels.market.add.title') }).first();
  await dialog.getByPlaceholder(copyFirst('panels.market.add.specPlaceholder')).first().fill('@dsh-workbench/module-hello');
  await dialog.getByRole('button').last().evaluate((node) => (node as HTMLElement).click());
  await expectBodyText(page, copyFirst('panels.market.add.inspectTimeout'), 40_000);
  await expect.poll(() => retryEnabled(page), { timeout: 10_000 }).toBe(true);
};

const checkHang = async (page: Page): Promise<void> => {
  await openMarketPanel(page);
  await stripOverlays(page);
  await expectBodyText(page, copyFirst('panels.market.checkFailed'), 45_000);
  const check = page.getByRole('button', { name: copyFirst('panels.market.checkAll') }).first();
  await expect(check).toBeEnabled({ timeout: 10_000 });
};

const allow503 = { allowConsole: [/503/u] } as const;

export const MARKET_INTERMEDIATE_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'state-market-capability-down': { ...allow503, run: capabilityDown, timeout: 60_000 },
  'state-market-manifests-hang': { ...allow503, run: manifestsHang, timeout: 70_000 },
  'state-market-check-hang': { run: checkHang, timeout: 70_000 },
  'state-market-versions-fail': { ...allow503, run: versionsFail, timeout: 60_000 },
  'state-market-plugins-fail': { ...allow503, run: pluginsFail, timeout: 60_000 },
  'state-market-detail-deps-unknown': { run: detailDeps, timeout: 60_000 },
  'state-market-discover-ready': { run: discoverReady, timeout: 60_000 },
  'state-market-add-inspect-hang': { ...allow503, run: addInspectHang, timeout: 90_000 },
};
