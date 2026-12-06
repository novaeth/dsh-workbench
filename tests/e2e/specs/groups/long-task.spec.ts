import { test, expect } from '../../fixtures/index.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

test('长任务场景显示任务标题', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.id === 'long-task-running');
  test.skip(scene === undefined, '缺场景 long-task-running');
  if (scene === undefined) return;
  await setScene(scene);
  await expect(appPage.getByText('发布 1.5.7').first()).toBeVisible();
});
