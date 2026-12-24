import { test, expect, reloadWorkbench } from '../../fixtures/index.js';
import { openMarketDetail, openMarketPanel } from '../../lib/assertions.js';
import { bootGate, stripOverlays } from '../../lib/overlays.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();
const sceneOf = (id: string) => {
  const found = scenes.find((one) => one.id === id);
  if (found === undefined) throw new Error(`场景清单里没有 ${id}`);
  return found;
};

test('场景复现（中间态复现 / 启动页读失败）：preflight 失败不会把启动页直接放行', async ({ workbench, runtime, appPage }) => {
  test.setTimeout(120_000);
  await workbench.setScene(sceneOf('state-gate-preflight-failure').id);
  await reloadWorkbench(appPage, runtime);
  const gate = bootGate(appPage);
  await expect(gate).toBeVisible({ timeout: 20_000 });
  await appPage.waitForTimeout(1_200);
  await expect(gate).toBeVisible({ timeout: 2_000 });
  await expect(gate).toBeHidden({ timeout: 30_000 });
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  await openMarketDetail(appPage, 'argocd');
  await expect(appPage.getByRole('button', { name: '卸载 argocd', exact: true })).toBeVisible({
    timeout: 20_000,
  });
});
