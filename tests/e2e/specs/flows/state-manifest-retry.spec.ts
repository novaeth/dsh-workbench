import { test, expect, reloadWorkbench } from '../../fixtures/index.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { stripOverlays } from '../../lib/overlays.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();
const sceneOf = (id: string) => {
  const found = scenes.find((one) => one.id === id);
  if (found === undefined) throw new Error(`场景清单里没有 ${id}`);
  return found;
};

test('场景复现（中间态复现 / 安装清单失败一次）：清单读失败出失败卡，故障解除后行回来', async ({ setScene, workbench, appPage, runtime }) => {
  test.setTimeout(150_000);
  await setScene(sceneOf('state-manifest-failed-once'));
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  const panel = appPage.locator('#workbench-market-panel-installed');
  await expect(panel.getByText('无法读取安装清单').first()).toBeVisible({ timeout: 25_000 });
  await expect(panel.getByRole('button', { name: '重试', exact: true }).first()).toBeVisible({ timeout: 25_000 });
  await workbench.setScene('state-manifest-failed-once', {
    quiet: true,
    faults: { 'unit-manifests': { kind: 'latency', ms: 0 } },
  });
  await reloadWorkbench(appPage, runtime);
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  await expect(panel.getByText('无法读取安装清单')).toHaveCount(0, { timeout: 25_000 });
  await expect(appPage.getByText('argocd').first()).toBeVisible({ timeout: 25_000 });
  await stripOverlays(appPage);
  await test.info().attach('清单读回来后行恢复', {
    body: await appPage.screenshot(),
    contentType: 'image/png',
  });
});
