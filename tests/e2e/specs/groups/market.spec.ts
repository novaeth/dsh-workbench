import { test, expect } from '../../fixtures/index.js';
import { copyFirst } from '../../lib/copy.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

test('market-ok 显示模块行', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.id === 'market-ok');
  test.skip(scene === undefined, '缺场景 market-ok');
  if (scene === undefined) return;
  await setScene(scene);
  await expect(appPage.getByText('argocd').first()).toBeVisible();
});

test('panel-card-crash 保留卡片失败卡', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.id === 'panel-card-crash');
  test.skip(scene === undefined, '缺场景 panel-card-crash');
  if (scene === undefined) return;
  await setScene(scene);
  const stem = copyFirst('panels.cardBroken').split('{')[0]?.trim() ?? '';
  await expect(appPage.getByText(stem).first()).toBeVisible();
});
