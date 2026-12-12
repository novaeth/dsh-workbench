import { test, expect } from '../../fixtures/index.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { stripOverlays } from '../../lib/overlays.js';
import { copyFirst } from '../../lib/copy.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();
const sceneOf = (id: string) => {
  const found = scenes.find((one) => one.id === id);
  if (found === undefined) throw new Error(`场景清单里没有 ${id}`);
  return found;
};

test('市场中间态验收 / 发现页刷新失败要显示 stale 提示', async ({ setScene, workbench, appPage }) => {
  test.setTimeout(150_000);
  await setScene(sceneOf('state-market-discover-ready'));
  await openMarketPanel(appPage);
  const discoverTab = appPage.getByRole('tab', { name: '发现', exact: true });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await stripOverlays(appPage);
    try {
      await discoverTab.click({ timeout: 5_000 });
      break;
    } catch {
      await appPage.waitForTimeout(300);
    }
  }
  await expect(appPage.getByText('argocd（发现页）').first()).toBeVisible({ timeout: 15_000 });
  await workbench.setScene('state-market-discover-ready', {
    quiet: true,
    faults: { 'panels/market-discover': { kind: 'http', status: 503, times: 1 } },
  });
  await appPage.getByRole('button', { name: copyFirst('panels.discover.refresh'), exact: true }).first().evaluate((node) => (node as HTMLElement).click());
  await expect(appPage.getByText(copyFirst('panels.discover.stale')).first()).toBeVisible({ timeout: 20_000 });
  await expect(appPage.getByText('argocd（发现页）').first()).toBeVisible({ timeout: 10_000 });
});
