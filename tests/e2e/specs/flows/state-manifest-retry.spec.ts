import { test, expect } from '../../fixtures/index.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { stripOverlays } from '../../lib/overlays.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();
const sceneOf = (id: string) => {
  const found = scenes.find((one) => one.id === id);
  if (found === undefined) throw new Error(`场景清单里没有 ${id}`);
  return found;
};

test('场景复现（中间态复现 / 安装清单失败一次）：失败卡的重试是真按钮', async ({ setScene, appPage }) => {
  test.setTimeout(150_000);
  await setScene(sceneOf('state-manifest-failed-once'));
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  const panel = appPage.locator('#workbench-market-panel-installed');
  await expect(panel.getByText('无法读取安装清单').first()).toBeVisible({ timeout: 25_000 });
  await panel.getByRole('button', { name: '重试', exact: true }).first().evaluate((node) => (node as HTMLElement).click());
  await expect(panel.getByText('无法读取安装清单')).toHaveCount(0, { timeout: 25_000 });
  await expect(appPage.getByText('argocd').first()).toBeVisible({ timeout: 25_000 });
  await stripOverlays(appPage);
  await test.info().attach('点重试后清单恢复', {
    body: await appPage.screenshot(),
    contentType: 'image/png',
  });
});
