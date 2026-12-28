import { expect, type Locator, type Page } from '@playwright/test';
import { copyFirst } from './copy.js';
import { dismissOnboarding, openAddDialog } from './assertions.js';

export async function expectBodyText(page: Page, text: string, timeout = 8_000): Promise<void> {
  await expect(page.locator('body'), `正文缺少：${text}`).toContainText(text, { timeout });
}

export async function expectBodyNotText(page: Page, text: string): Promise<void> {
  await expect(page.locator('body')).not.toContainText(text);
}

export async function clickShown(locator: Locator, timeout = 15_000): Promise<void> {
  await locator.waitFor({ state: 'visible', timeout });
  await locator.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout });
}

export async function clickButton(page: Page, name: string): Promise<void> {
  await clickShown(page.getByRole('button', { name, exact: true }).first());
}

export interface AddVerifyOptions {
  readonly spec?: string;
  readonly check: string;
  readonly absent?: readonly string[];
  readonly install?: boolean;
  readonly installText?: string;
  readonly cancel?: boolean;
  readonly cancelText?: string;
  readonly remove?: boolean;
  readonly done: string;
}

export async function addCheck(page: Page, options: AddVerifyOptions): Promise<void> {
  await openAddDialog(page);
  const input = page.getByPlaceholder(copyFirst('panels.market.add.specPlaceholder')).first();
  await input.fill(options.spec ?? '@acme/module-hello');
  const run = page.getByRole('button', { name: copyFirst('panels.market.add.run'), exact: true }).first();
  await clickShown(run);
  await expectBodyText(page, options.check);
  for (const text of options.absent ?? []) await expectBodyNotText(page, text);
  if (options.install === true) {
    await dismissOnboarding(page);
    await expect(run).toBeVisible();
    await page.waitForTimeout(100);
    await clickShown(run);
    if (options.installText !== undefined) await expectBodyText(page, options.installText);
  }
  if (options.cancel === true) {
    await clickButton(page, copyFirst('panels.market.add.cancel'));
    await expectBodyText(page, options.cancelText ?? copyFirst('panels.market.add.cancelled'));
  }
  if (options.remove === true) {
    await clickButton(page, copyFirst('panels.market.add.remove'));
    await expectBodyText(page, '模块已移除');
  }
  await expectBodyText(page, options.done);
}
