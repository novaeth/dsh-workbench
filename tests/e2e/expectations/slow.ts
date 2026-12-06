import type { Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { openMarketPanel } from '../lib/assertions.js';
import { expectBodyText } from '../lib/verify.js';

function slow(...texts: readonly string[]) {
  return async (page: Page): Promise<void> => {
    await openMarketPanel(page);
    for (const text of texts) await expectBodyText(page, text, 10_000);
  };
}

export const SLOW_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'slow-self-update-queued': { run: slow('正在更新…', '1.5.5 → 1.5.6') },
  'slow-self-update-running': {
    run: slow('本次更新需要先退出 Desktop', '退出后会自动完成，无需再次操作。'),
  },
  'slow-self-update-pending-restart': { run: slow('新版本已就绪，重启后生效。') },
  'slow-install-working': { run: slow('正在安装…', '仍在进行，可能较慢') },
  'slow-update-working': { run: slow('正在更新…', '仍在进行，可能较慢', 'cmdb1.1.10 → 1.1.12') },
  'slow-uninstall-working': { run: slow('正在卸载…', '仍在进行，可能较慢', 'jenkins1.0.0') },
  'slow-install-awaiting': { run: slow('正在安装…', '仍在进行，可能较慢') },
  'slow-update-pending-restart': { run: slow('cmdb1.1.12', '未生效', '重启后生效') },
  'slow-uninstall-succeeded': { run: slow('jenkins', '已卸载', '安装') },
  'slow-cross-install-update': { run: slow('正在更新…', '正在安装…', '仍在进行，可能较慢') },
  'slow-cross-update-uninstall': { run: slow('正在更新…', '正在卸载…', '仍在进行，可能较慢') },
  'slow-cross-self-update-install': { run: slow('正在检测', '正在安装…', '仍在进行，可能较慢') },
  'slow-cross-three': { run: slow('正在更新…', '正在卸载…', '安装') },
  'slow-cross-confirming': { run: slow('正在确认是否已生效', '正在安装…', '已卸载') },
  'slow-cross-plugin': { run: slow('正在更新…', '正在安装…', 'inventory') },
  'slow-cross-success-mixed': { run: slow('正在更新…', '已卸载', 'argocd') },
  'slow-live': {
    run: async (page) => {
      await slow('有新版本', '更新', 'jenkins', '卸载')(page);
      await page.clock.install();
      await page.getByRole('listitem').filter({ hasText: 'cmdb' }).first().getByRole('button', { name: '更新', exact: true }).click();
      await page.clock.fastForward(16_000);
      await expectBodyText(page, '正在更新…', 10_000);
      await expectBodyText(page, '1.1.12', 15_000);
    },
  },
};
