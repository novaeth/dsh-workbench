import { expect, type Page } from '@playwright/test';
import type { SceneExpectation } from '../lib/types.js';
import { dismissOnboarding, openAddDialog, openMarketDetail, openMarketPanel, reloadApp } from '../lib/assertions.js';
import { copyFirst } from '../lib/copy.js';
import { hostLabel } from '../lib/host-label.js';
import { addCheck, clickShown, expectBodyNotText, expectBodyText } from '../lib/verify.js';

async function openAudit(page: Page): Promise<void> {
  await openMarketPanel(page);
  await dismissOnboarding(page);
}

function rowOf(page: Page, unit: string) {
  return page.getByRole('listitem').filter({ hasText: unit }).first();
}

async function rowAction(page: Page, unit: string, name: string): Promise<void> {
  await clickShown(rowOf(page, unit).getByRole('button', { name, exact: true }).first());
}

async function update(page: Page, unit = 'cmdb'): Promise<void> {
  await openAudit(page);
  await rowAction(page, unit, copyFirst('panels.market.update'));
}

async function updateDeps(page: Page, unit = 'cmdb'): Promise<void> {
  await openAudit(page);
  await rowAction(page, unit, copyFirst('panels.market.updateDeps'));
}

async function reinstall(page: Page, unit = 'cmdb'): Promise<void> {
  await openAudit(page);
  await rowAction(page, unit, copyFirst('panels.market.reinstall'));
}

export const AUDIT_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'audit-batch-all-ok': {
    run: async (page) => {
      await openAudit(page);
      await clickShown(page.getByRole('button', { name: copyFirst('panels.market.updateAllPlugins'), exact: true }));
      await expectBodyText(page, '已更新 2 个', 15_000);
    },
  },
  'audit-bin-origin': {
    run: async (page) => {
      await updateDeps(page);
      await expectBodyText(page, '正在更新依赖…', 10_000);
      await expectBodyText(page, 'cmdb');
    },
  },
  'audit-build-approval': {
    run: async (page) => {
      await update(page);
      await expectBodyText(page, '允许并更新', 15_000);
      await clickShown(page.getByRole('button', { name: '允许并更新', exact: true }).first());
      await reloadApp(page);
      await openMarketPanel(page);
      await expectBodyText(page, '操作失败', 10_000);
      await expectBodyNotText(page, '允许并更新');
    },
  },
  'audit-cancel-install': {
    run: async (page) => {
      await addCheck(page, {
        check: '版本 1.0.0',
        install: true,
        installText: '模块安装中…',
        cancel: true,
        cancelText: '已取消',
        done: '已取消',
      });
    },
  },
  'audit-dependency-lock': {
    run: async (page) => {
      await updateDeps(page);
      await expectBodyText(page, '正在更新依赖…', 10_000);
      await expectBodyText(page, '已安装', 10_000);
    },
  },
  'audit-failed-success': {
    run: async (page) => {
      await update(page);
      await expectBodyText(page, '操作失败', 15_000);
      await reloadApp(page);
      await openMarketPanel(page);
      await expectBodyText(page, '操作失败', 15_000);
    },
  },
  'audit-landing-timeout': {
    run: async (page) => {
      await update(page);
      await expectBodyText(page, '正在更新…', 10_000);
      await expectBodyText(page, '已安装', 15_000);
      await expectBodyNotText(page, '操作失败');
    },
  },
  'audit-poll-abort': {
    run: async (page) => {
      await update(page);
      await expectBodyText(page, '正在更新…', 10_000);
      await expectBodyText(page, '1.1.12', 20_000);
    },
  },
  'audit-reinstall-toast': {
    run: async (page) => {
      await reinstall(page);
      await expectBodyText(page, '已重新安装', 15_000);
    },
  },
  'audit-restart-spec': {
    run: async (page) => {
      await openAddDialog(page);
      await addCheck(page, {
        check: '版本 1.0.0',
        install: true,
        installText: '重启',
        done: '重启',
      });
      await clickShown(page.getByRole('button', { name: copyFirst('panels.market.add.close'), exact: true }).first());
      await expectBodyText(page, '未生效', 10_000);
      await expectBodyText(page, '重启后生效');
    },
  },
  'audit-restart-update': {
    run: async (page) => {
      await update(page);
      await expectBodyText(page, '未生效', 15_000);
      await expectBodyText(page, '重启后生效');
      await expect(page.getByRole('button', { name: copyFirst('panels.market.update'), exact: true }).first()).toBeHidden();
    },
  },
  'audit-self-update-swap': {
    run: async (page) => {
      const pendingRestart = copyFirst('panels.market.selfUpdatePendingRestart').replace('{host}', hostLabel());
      await openAudit(page);
      await clickShown(page.getByRole('button', { name: copyFirst('panels.market.update'), exact: true }).first());
      await expectBodyText(page, pendingRestart, 10_000);
      await expectBodyNotText(page, copyFirst('panels.market.updating'));
      await page.waitForTimeout(4_000);
      await expectBodyText(page, pendingRestart, 5_000);
      await expectBodyNotText(page, copyFirst('panels.market.updating'));
    },
  },
  'audit-two-failures': {
    run: async (page) => {
      await openAudit(page);
      await rowAction(page, 'argocd', copyFirst('panels.market.update'));
      await expectBodyText(page, '操作失败', 15_000);
      await rowAction(page, 'cmdb', copyFirst('panels.market.update'));
      await expect(page.getByText('操作失败').first()).toBeVisible({ timeout: 15_000 });
    },
  },
  'audit-unconfirmed': {
    run: async (page) => {
      await update(page);
      await expectBodyText(page, '状态未知', 15_000);
      await expectBodyText(page, '已安装');
    },
  },
  'audit-uninstall-lock': {
    run: async (page) => {
      await openAudit(page);
      await openMarketDetail(page, 'jenkins');
      const uninstall = copyFirst('panels.market.uninstallLabel').replace('{name}', 'jenkins');
      await clickShown(page.getByRole('button', { name: uninstall }));
      const dialog = page.locator('[role="dialog"]').last();
      const ack = dialog.getByRole('checkbox');
      if (await ack.count() > 0) await ack.check();
      await dismissOnboarding(page);
      await clickShown(dialog.getByRole('button', { name: copyFirst('panels.market.confirmYes') }));
      await expect(page.getByText(copyFirst('panels.market.uninstalling')).first()).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(copyFirst('panels.market.toastUninstalled').replace('{name}', 'jenkins')).first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('button', { name: copyFirst('panels.market.uninstallLabel').replace('{name}', 'jenkins') })).toBeHidden({ timeout: 10_000 });
    },
  },
  'audit-update-all': {
    run: async (page) => {
      await openAudit(page);
      await clickShown(page.getByRole('button', { name: copyFirst('panels.market.updateAllPlugins'), exact: true }));
      await expect(page.getByText('操作失败').first()).toBeVisible({ timeout: 15_000 });
    },
  },
  'audit-working-forever': {
    run: async (page) => {
      await update(page);
      await expectBodyText(page, '上次操作中断', 10_000);
    },
  },
};
