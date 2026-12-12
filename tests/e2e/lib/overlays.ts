import type { Locator, Page } from '@playwright/test';
import { copyFirst } from './copy.js';

export async function stripOverlays(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const node of document.querySelectorAll('[aria-modal="true"]')) node.remove();
    for (const node of document.querySelectorAll('[role="presentation"]')) node.remove();
    for (const node of document.querySelectorAll('[class*="_mask"]')) node.remove();
    const root = document.getElementById('root');
    if (root !== null) root.inert = false;
  });
}

export async function clickThrough(page: Page, role: 'button' | 'link', name: string): Promise<void> {
  await stripOverlays(page);
  const button = page.getByRole(role, { name, exact: true }).first();
  await button.waitFor({ state: 'attached', timeout: 15_000 });
  await button.evaluate((node) => (node as HTMLElement).click());
}

export function bootGate(page: Page): Locator {
  return page.locator(`[aria-modal="true"][aria-label="${copyFirst('env.title')}"]`).first();
}
