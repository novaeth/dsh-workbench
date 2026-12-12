import { mkdirSync } from 'node:fs';
import { test } from '../../fixtures/index.js';
import { readCatalog } from '../../lib/scenes.js';
import { openMarketPanel } from '../../lib/assertions.js';
import { stripOverlays } from '../../lib/overlays.js';
import { copyFirst } from '../../lib/copy.js';
import type { SceneInfo } from '../../lib/types.js';

const SHOTS = process.env.WB_SHOTS_DIR ?? '/tmp/wb-shots';
const scenes = readCatalog();

function sceneOf(id: string): SceneInfo {
  const scene = scenes.find((one) => one.id === id);
  if (scene === undefined) throw new Error(`没有场景：${id}`);
  return scene;
}

test.skip(process.env.WB_E2E_SHOTS !== '1', '只在 WB_E2E_SHOTS=1 时截图');

test('截图 · 行内动作步骤', async ({ setScene, appPage }) => {
  await setScene(sceneOf('market-progress-action'));
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  await appPage.getByText('2/6').first().waitFor();
  mkdirSync(SHOTS, { recursive: true });
  await appPage.screenshot({ path: `${SHOTS}/action-step.png`, fullPage: true });
});

test('截图 · 检查分区进度', async ({ setScene, appPage }) => {
  await setScene(sceneOf('market-progress-check'));
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  const checkAll = appPage.getByRole('button', { name: copyFirst('panels.market.checkAll'), exact: true });
  await appPage.waitForFunction(
    () => {
      const button = document.querySelector('button[aria-label="检查全部更新"]');
      return button !== null && !(button as HTMLButtonElement).disabled;
    },
    undefined,
    { timeout: 20_000 },
  );
  await checkAll.evaluate((node) => (node as HTMLElement).click());
  await appPage.getByText('正在检查 4/9').first().waitFor();
  await appPage.getByText('正在检查 3/7').first().waitFor();
  await stripOverlays(appPage);
  mkdirSync(SHOTS, { recursive: true });
  await appPage.screenshot({ path: `${SHOTS}/check-progress.png`, fullPage: true });
});

test('截图 · 落地确认次数', async ({ setScene, appPage }) => {
  await setScene(sceneOf('market-progress-landing'));
  await openMarketPanel(appPage);
  await stripOverlays(appPage);
  await appPage.getByText('第 2 次').first().waitFor();
  mkdirSync(SHOTS, { recursive: true });
  await appPage.screenshot({ path: `${SHOTS}/landing-attempt.png`, fullPage: true });
});
