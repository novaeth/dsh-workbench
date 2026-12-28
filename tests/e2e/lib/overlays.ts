import type { Locator, Page } from '@playwright/test';
import { copyFirst } from './copy.js';

export async function stripOverlays(page: Page): Promise<void> {
  await page.evaluate(() => {
    const overlays = Array.from(
      document.querySelectorAll('[aria-modal="true"], [role="presentation"], [class*="_mask"]'),
    );
    for (const node of overlays) {
      const element = node as HTMLElement;
      element.style.setProperty('display', 'none', 'important');
      element.style.setProperty('pointer-events', 'none', 'important');
      element.setAttribute('aria-hidden', 'true');
    }
    const root = document.getElementById('root');
    if (root !== null) root.inert = false;
  });
}

export async function clickThrough(page: Page, role: 'button' | 'link', name: string): Promise<void> {
  await stripOverlays(page);
  const button = page.getByRole(role, { name, exact: true }).first();
  await button.waitFor({ state: 'attached', timeout: 15_000 });
  await button.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 15_000 });
}

export function bootGate(page: Page): Locator {
  return page.locator(`[aria-modal="true"][aria-label="${copyFirst('env.title')}"]`).first();
}
