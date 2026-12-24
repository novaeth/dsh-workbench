import { test, expect } from '../../fixtures/index.js';
import { dismissOnboarding, openMarketDetail, openMarketPanel } from '../../lib/assertions.js';
import { copyFirst } from '../../lib/copy.js';
import { clickShown } from '../../lib/verify.js';
import { readCatalog } from '../../lib/scenes.js';

const scenes = readCatalog();

test('audit-uninstall-lock 卸载 jenkins 后落地', async ({ setScene, appPage }) => {
  const scene = scenes.find((one) => one.id === 'audit-uninstall-lock');
  test.skip(scene === undefined, '缺场景 audit-uninstall-lock');
  if (scene === undefined) return;
  await setScene(scene);
  await openMarketPanel(appPage);
  await expect(appPage.getByText('jenkins').first()).toBeVisible({ timeout: 20_000 });
  await dismissOnboarding(appPage);
  await openMarketDetail(appPage, 'jenkins');
  const uninstallName = copyFirst('panels.market.uninstallLabel').replace('{name}', 'jenkins');
  await clickShown(appPage.getByRole('button', { name: uninstallName }));
  const dialog = appPage.locator('[role="dialog"]').last();
  await expect(dialog).toBeVisible();
  const ack = dialog.getByRole('checkbox');
  if (await ack.count() > 0) await ack.check();
  await dismissOnboarding(appPage);
  await clickShown(dialog.getByRole('button', { name: copyFirst('panels.market.confirmYes') }));
  const uninstalling = copyFirst('panels.market.uninstalling');
  await expect(appPage.getByText(uninstalling).first()).toBeVisible({ timeout: 10_000 });
  const toast = copyFirst('panels.market.toastUninstalled').replace('{name}', 'jenkins');
  await expect(appPage.getByText(toast).first()).toBeVisible({ timeout: 20_000 });
});
