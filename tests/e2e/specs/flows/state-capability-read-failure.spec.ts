import { test, expect } from '../../fixtures/index.js';
import { openMarketDetail, openMarketPanel } from '../../lib/assertions.js';
import { stripOverlays } from '../../lib/overlays.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();
const sceneOf = (id: string) => {
  const found = scenes.find((one) => one.id === id);
  if (found === undefined) throw new Error(`场景清单里没有 ${id}`);
  return found;
};

test('场景复现（中间态复现 / 能力读数失败一次）：读失败后会自动恢复', async ({ setScene, appPage }) => {
  test.setTimeout(120_000);
  await setScene(sceneOf('state-capability-failed-once'));
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  await openMarketDetail(appPage, 'argocd');
  await expect(appPage.getByRole('button', { name: '卸载 argocd', exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await stripOverlays(appPage);
  await test.info().attach('读失败后恢复', {
    body: await appPage.screenshot(),
    contentType: 'image/png',
  });
});
