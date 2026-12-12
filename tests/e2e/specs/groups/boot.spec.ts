import { test } from '../../fixtures/index.js';
import { expectBodyText } from '../../lib/verify.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

test('启动页场景显示 gate', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.group === '启动页');
  test.skip(scene === undefined, '缺启动页场景');
  if (scene === undefined) return;
  await setScene(scene);
  await expectBodyText(appPage, '工作台模块市场', 15_000);
});
