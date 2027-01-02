import { expect, type ConsoleMessage as PwConsoleMessage, type Locator, type Page } from '@playwright/test';
import { copyFirst } from './copy.js';
import { clickThrough, stripOverlays } from './overlays.js';
import type { ConsoleMessage, SceneInfo } from './types.js';

const CONTINUE_KEYS = ['env.failed.continue', 'env.bridge.continue', 'env.diy.continue'] as const;
const MARKET_NAV = /工作台模块市场|模块市场/u;

function gateLocator(page: Page) {
  return page.locator(`[aria-modal="true"][aria-label="${copyFirst('env.title')}"]`);
}

function panelNav(page: Page) {
  return page.locator(`nav[aria-label="${copyFirst('panels.label')}"]`);
}

export async function reloadApp(page: Page): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitEntry(page, panelNav(page));
  await panelNav(page).waitFor({ state: 'visible', timeout: 180_000 });
  await dismissWelcome(page);
}

export async function waitEntry(page: Page, target: Locator): Promise<boolean> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (await tryDismissBootGate(page)) continue;
    if (await target.isVisible().catch(() => false)) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

export async function tryDismissBootGate(page: Page): Promise<boolean> {
  const gate = gateLocator(page);
  if (!(await gate.isVisible().catch(() => false))) return false;
  for (const key of CONTINUE_KEYS) {
    const button = gate.getByRole('button', { name: copyFirst(key) }).first();
    if (await button.isVisible().catch(() => false)) {
      await button.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 10_000 });
      await expect(gate).toBeHidden({ timeout: 10_000 });
      return true;
    }
  }
  return false;
}

export async function dismissWelcome(page: Page): Promise<void> {
  const dialog = page
    .getByRole('dialog', { name: /开始使用|Get started/u })
    .or(page.locator('[aria-modal="true"]').filter({ hasText: /开始使用|Get started/u }))
    .first();
  if (!(await dialog.isVisible().catch(() => false))) return;
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(300);
  if (!(await dialog.isVisible().catch(() => false))) return;
  const close = dialog.getByRole('button', { name: /关闭|Close/u }).first();
  if (await close.isVisible().catch(() => false)) {
    await close.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 10_000 }).catch(() => undefined);
    await expect(dialog).toBeHidden({ timeout: 10_000 }).catch(() => undefined);
    return;
  }
  const later = page.getByRole('button', { name: /稍后配置|Set up later|Later/u }).first();
  if (await later.isVisible().catch(() => false)) {
    await later.click({ timeout: 10_000 });
    await expect(dialog).toBeHidden({ timeout: 10_000 }).catch(() => undefined);
    return;
  }
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.locator('button').first().evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 10_000 }).catch(() => undefined);
    await expect(dialog).toBeHidden({ timeout: 10_000 }).catch(() => undefined);
  }
}

export async function openPanelConfig(page: Page): Promise<void> {
  await dismissWelcome(page);
  const trigger = page.getByRole('button', { name: copyFirst('panels.title'), exact: true }).first();
  if (await trigger.isVisible().catch(() => false)) {
    await trigger.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 10_000 });
  }
  const dialog = page.getByRole('dialog', { name: copyFirst('panels.title') }).first();
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByText(copyFirst('panels.title')).first()).toBeVisible({ timeout: 10_000 });
}

export async function openMarketPanel(page: Page): Promise<void> {
  await tryDismissBootGate(page);
  await dismissWelcome(page);
  const nav = page.getByRole('button', { name: MARKET_NAV }).first();
  await waitEntry(page, nav);
  if (!(await nav.isVisible().catch(() => false))) return;
  await nav.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 15_000 });
  await expect(page.getByText('添加模块').first()).toBeVisible({ timeout: 10_000 }).catch(() => undefined);
  await dismissWelcome(page);
  const installed = page.getByRole('button', { name: copyFirst('panels.market.tabInstalled'), exact: true }).first();
  if (await installed.isVisible().catch(() => false)) {
    await installed.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 10_000 });
    await page.waitForTimeout(200);
  }
  await stripOverlays(page);
}

export async function openMarketDetail(page: Page, name: string): Promise<void> {
  await clickThrough(page, 'button', copyFirst('panels.market.openDetail').replace('{name}', name));
  await expect(page.locator('[data-market-detail]').first()).toBeVisible({ timeout: 15_000 });
}

export async function openAddDialog(page: Page): Promise<void> {
  await tryDismissBootGate(page);
  const dialog = page.getByRole('dialog').filter({ hasText: copyFirst('panels.market.add.title') }).first();
  if (await dialog.isVisible().catch(() => false)) return;
  await dismissWelcome(page);
  const before = await panelProbe(page);
  const nav = page.getByRole('button', { name: MARKET_NAV }).first();
  await waitEntry(page, nav);
  let trail = '';
  const seen: string[] = [];
  const onPageError = (error: Error): void => {
    seen.push(`pageerror ${error.message.slice(0, 200)}`);
  };
  const onConsole = (message: PwConsoleMessage): void => {
    if (message.type() === 'error') seen.push(`console ${message.text().slice(0, 200)}`);
  };
  page.on('pageerror', onPageError);
  page.on('console', onConsole);
  try {
    if (await nav.isVisible().catch(() => false)) {
      await nav.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 15_000 });
    }
    await dismissWelcome(page);
    const add = page.getByRole('button', { name: copyFirst('panels.market.add.open'), exact: true }).first();
    await add.waitFor({ state: 'visible', timeout: 15_000 });
    trail = await selectionTrail(page);
    await add.evaluate((node) => (node as HTMLElement).click(), undefined, { timeout: 15_000 });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
  } catch (error) {
    const after = await panelProbe(page);
    const pageErrors = seen.length === 0 ? '无' : seen.join('｜');
    const late = await selectionTrail(page);
    throw new Error(`添加模块对话框没出来\n点导航前 ${before}\n点导航后 ${after}\n选中变化 ${trail === '' ? '无' : trail}｜再观察 ${late}\n页面报错 ${pageErrors}`, { cause: error });
  } finally {
    page.off('pageerror', onPageError);
    page.off('console', onConsole);
  }
}

async function selectionTrail(page: Page): Promise<string> {
  const trail: string[] = [];
  for (let tick = 0; tick < 10; tick += 1) {
    const snapshot = await page.getByRole('button', { name: MARKET_NAV }).evaluateAll((nodes) =>
      nodes
        .map((node) => `${(node.getAttribute('aria-label') ?? '').slice(0, 24)}:${node.getAttribute('aria-current') ?? '-'}`)
        .join('|'),
    );
    if (trail.at(-1) !== snapshot) trail.push(snapshot);
    await page.waitForTimeout(100);
  }
  return trail.length === 0 ? '无' : trail.join(' → ');
}

async function panelProbe(page: Page): Promise<string> {
  const rows = await page.getByRole('button', { name: MARKET_NAV }).evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        name: node.getAttribute('aria-label') ?? '',
        current: node.getAttribute('aria-current') ?? '',
        text: (node.textContent ?? '').trim().slice(0, 20),
        shown: box.width > 0 && box.height > 0,
      };
    }),
  );
  const dialogs = await page.getByRole('dialog').count();
  const adds = await page.getByRole('button', { name: copyFirst('panels.market.add.open'), exact: true }).evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    }),
  );
  const shown = adds.filter((visible) => visible).length;
  return `导航 ${JSON.stringify(rows)}；对话框 ${String(dialogs)} 个；添加模块按钮 ${String(adds.length)} 个（可见 ${String(shown)}）；地址 ${page.url()}`;
}

export async function dismissWelcomeNotice(page: Page): Promise<void> {
  const notice = page.locator('[aria-modal="true"][aria-label="预览版说明"]');
  if (!(await notice.isVisible().catch(() => false))) return;
  const button = notice.getByRole('button', { name: /继续|Continue/u }).first();
  if (await button.isVisible().catch(() => false)) {
    await button.click();
    await expect(notice).toBeHidden({ timeout: 10_000 });
  }
}

async function waitForGateToLeave(page: Page, timeout: number): Promise<boolean> {
  if (!(await gateLocator(page).isVisible().catch(() => false))) return true;
  if (await tryDismissBootGate(page)) return true;
  await gateLocator(page).waitFor({ state: 'hidden', timeout }).catch(() => undefined);
  return !(await gateLocator(page).isVisible().catch(() => false));
}

const BOOT_CLOSES = new Set(['boot-ready', 'boot-warn-extension-version']);

async function bootReadyOrShell(page: Page): Promise<boolean> {
  const gate = await gateLocator(page).isVisible().catch(() => false);
  const shell = await panelNav(page).isVisible().catch(() => false);
  return gate || shell;
}

export async function waitForShell(page: Page, scene: SceneInfo): Promise<void> {
  if (scene.group === '启动页') {
    if (BOOT_CLOSES.has(scene.id)) {
      await dismissWelcome(page);
      await expect.poll(() => bootReadyOrShell(page), { timeout: 20_000 }).toBe(true);
      return;
    }
    await expect(gateLocator(page)).toBeVisible({ timeout: 20_000 });
    return;
  }
  await waitEntry(page, panelNav(page));
  await expect(panelNav(page)).toBeVisible({ timeout: 20_000 });
  if (!(await waitForGateToLeave(page, 20_000))) {
    const body = await page.locator('body').innerText().catch(() => '');
    throw new Error(`场景 ${scene.id} 被启动页挡住：${body.slice(0, 800)}`);
  }
  await dismissWelcomeNotice(page);
  await dismissWelcome(page);
}

export async function expectNoErrorBoundary(page: Page, scene: SceneInfo): Promise<void> {
  await dismissWelcome(page);
  if (scene.group !== '启动页' && !(await waitForGateToLeave(page, 10_000))) {
    const gateBody = await page.locator('body').innerText().catch(() => '');
    throw new Error(`场景 ${scene.id} 被启动页挡住：${gateBody.slice(0, 800)}`);
  }
  const body = await page.locator('body').innerText();
  const entryFailed = copyFirst('entry.failed');
  if (body.includes(entryFailed)) {
    throw new Error(`场景 ${scene.id} 出现入口边界失败：${entryFailed}`);
  }
  const cardBroken = copyFirst('panels.cardBroken').split('{')[0].trim();
  if (scene.id !== 'panel-card-crash' && body.includes(cardBroken)) {
    throw new Error(`场景 ${scene.id} 出现卡片边界失败：${cardBroken}`);
  }
}

async function markerVisible(page: Page, scene: SceneInfo): Promise<boolean> {
  const group = scene.group;
  if (group === '面板' || group === '面板配置') return panelNav(page).isVisible();
  if (group === '添加模块') return page.locator('[role="dialog"]').first().isVisible();
  if (group === '长任务') return page.getByText(copyFirst('longTask.list.title')).first().isVisible();
  if (group.startsWith('市场') || group === '工作台' || group === '审计复现' || group === '电脑卡 · 网络慢') {
    return page.getByText(copyFirst('panels.tab.market')).first().isVisible();
  }
  return true;
}

export async function expectGroupMarker(page: Page, scene: SceneInfo): Promise<void> {
  if (scene.group === '启动页') {
    if (BOOT_CLOSES.has(scene.id)) {
      await dismissWelcome(page);
      await expect.poll(() => bootReadyOrShell(page), { timeout: 20_000 }).toBe(true);
      return;
    }
    await expect(gateLocator(page)).toBeVisible({ timeout: 20_000 });
    return;
  }
  await dismissWelcomeNotice(page);
  await dismissWelcome(page);
  if (scene.group === '长任务') {
    const tasks = await page.evaluate(async () => {
      const response = await fetch('/workbench/api/long-tasks');
      if (!response.ok) return null;
      const payload = await response.json() as { ok?: unknown; runs?: { headline?: unknown }[] };
      if (payload.ok !== true || !Array.isArray(payload.runs)) return null;
      return { count: payload.runs.length, headline: payload.runs[0]?.headline };
    });
    if (tasks !== null) {
      if (typeof tasks.headline === 'string' && tasks.headline !== '') {
        await expect(page.getByText(tasks.headline).first()).toBeVisible({ timeout: 15_000 });
        return;
      }
      if (tasks.count === 0) {
        await expect(panelNav(page)).toBeVisible({ timeout: 15_000 });
        return;
      }
    }
  }
  const until = Date.now() + 15_000;
  while (Date.now() < until) {
    await dismissWelcome(page);
    await dismissWelcomeNotice(page);
    if (await gateLocator(page).isVisible().catch(() => false)) {
      if (await tryDismissBootGate(page)) continue;
      await page.waitForTimeout(250);
      continue;
    }
    if (await markerVisible(page, scene)) return;
    await page.waitForTimeout(250);
  }
  throw new Error(`场景 ${scene.id} 没出现分组标记（group=${scene.group}）`);
}

export function expectConsole(scene: SceneInfo, messages: readonly ConsoleMessage[], allowed: readonly RegExp[] = []): void {
  const unexpected = messages.filter((message) => !allowed.some((pattern) => pattern.test(message.text)));
  expect(unexpected, `场景 ${scene.id} 有非白名单 console 错误`).toEqual([]);
}
