import { expect, type Locator, type Page } from '@playwright/test';
import { copyFirst } from './copy.js';
import { dismissWelcome, openAddDialog } from './assertions.js';
import { TERMINAL_STATUSES, type ActivityStatus } from '../../../packages/shared/dist/contract/protocol/market-activity.js';

export { dismissWelcome };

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
    await dismissWelcome(page);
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

interface JournalEntry {
  readonly target?: string;
  readonly status?: ActivityStatus;
}

export async function waitSettled(page: Page, targetMatcher: string, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const entries = await page.evaluate(async (): Promise<JournalEntry[] | null> => {
      const response = await fetch('/workbench/api/panels/market/journal');
      if (!response.ok) return null;
      const payload = (await response.json()) as { activity?: JournalEntry[] };
      return payload.activity ?? [];
    });
    const settled =
      entries !== null &&
      entries.some((entry) => (entry.target ?? '').includes(targetMatcher) && entry.status !== undefined && TERMINAL_STATUSES.has(entry.status));
    if (settled) return true;
    await page.waitForTimeout(400);
  }
  return false;
}

export async function watchToast(page: Page, text: string, mode: 'exact' | 'includes' = 'exact'): Promise<void> {
  await page.evaluate(
    ({ wanted, match }) => {
      const store = globalThis as unknown as { __wbToastHits?: number };
      store.__wbToastHits = 0;
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (!(node instanceof HTMLElement)) continue;
            const value = (node.textContent ?? '').trim();
            const hit = match === 'exact' ? value === wanted : value.includes(wanted);
            if (hit) store.__wbToastHits = (store.__wbToastHits ?? 0) + 1;
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    },
    { wanted: text, match: mode },
  );
}

export async function toastHits(page: Page): Promise<number> {
  return page.evaluate(() => (globalThis as unknown as { __wbToastHits?: number }).__wbToastHits ?? 0);
}
