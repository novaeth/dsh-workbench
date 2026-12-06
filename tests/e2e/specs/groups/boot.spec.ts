import { test, expect } from '../../fixtures/index.js';
import { copyFirst } from '../../lib/copy.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

test('启动页场景显示 gate', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.group === '启动页');
  test.skip(scene === undefined, '缺启动页场景');
  if (scene === undefined) return;
  await setScene(scene);
  await expect(appPage.locator(`[aria-modal="true"][aria-label="${copyFirst('env.title')}"]`)).toBeVisible();
});
