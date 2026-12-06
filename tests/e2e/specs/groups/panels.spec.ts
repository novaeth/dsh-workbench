import { test, expect } from '../../fixtures/index.js';
import { copyFirst } from '../../lib/copy.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

test('面板场景保留面板列表', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.group === '面板');
  test.skip(scene === undefined, '缺面板场景');
  if (scene === undefined) return;
  await setScene(scene);
  await expect(appPage.locator(`nav[aria-label="${copyFirst('panels.label')}"]`)).toBeVisible();
});
