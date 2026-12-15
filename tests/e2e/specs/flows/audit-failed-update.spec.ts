import { test, expect } from '../../fixtures/index.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { copyFirst } from '../../lib/copy.js';
import { clickShown } from '../../lib/verify.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

test('audit-failed-success 更新失败卡出现', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.id === 'audit-failed-success');
  test.skip(scene === undefined, '缺场景 audit-failed-success');
  if (scene === undefined) return;
  await setScene(scene);
  await openMarketPanel(appPage);
  await clickShown(appPage.getByRole('button', { name: copyFirst('panels.market.update'), exact: true }).first());
  await expect(appPage.getByText('操作失败').first()).toBeVisible({ timeout: 20_000 });
});
