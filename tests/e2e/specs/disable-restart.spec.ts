import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { tryDismissBootGate } from '../lib/assertions.js';
import { resolveChromeExecutable } from '../lib/chrome.js';
import { copyFirst } from '../lib/copy.js';
import { startWorkbench, stopWorkbench } from '../lib/profile.js';
import { RUNTIME_DIR, ROOT } from '../lib/runtime.js';

const HOME = path.join(RUNTIME_DIR, 'dsh-home-disable-restart');
const PROFILE = 'disable-restart';
const PATCH = path.join(HOME, 'profiles', PROFILE, 'cordis.patch.yml');
const MODULE = path.join(ROOT, 'packages', 'module-hello');
const GATE = `[aria-modal="true"][aria-label="${copyFirst('env.title')}"]`;
const PLUGINS_TAB = /^(插件|Plugins)$/u;

function patchText(): string {
  return fs.readFileSync(PATCH, 'utf8');
}

function rowDisabled(id: string): boolean {
  const lines = patchText().split(/\r?\n/u);
  const start = lines.findIndex((line) => new RegExp(`^\\s*-\\s+id:\\s*${id}\\s*$`, 'u').test(line));
  if (start === -1) return false;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (/^\s*-\s+(id|insert):/u.test(line)) break;
    if (/^\s+disabled:\s*true\s*$/u.test(line)) return true;
  }
  return false;
}

async function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    executablePath: resolveChromeExecutable(),
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
}

async function openApp(browser: Browser, started: { loginUrl: string; baseUrl: string }): Promise<{ page: Page; messages: string[] }> {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const messages: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') messages.push(`${message.type()}: ${message.text()}`);
  });
  await page.goto(started.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForURL((url) => url.origin === started.baseUrl && !url.searchParams.has('token'), { timeout: 30_000 }).catch(() => undefined);
  return { page, messages };
}

async function clickByText(page: Page, pattern: RegExp): Promise<boolean> {
  return page.evaluate((source) => {
    const wanted = new RegExp(source, 'u');
    const node = [...document.querySelectorAll<HTMLElement>('button, [role="button"], a')].find((candidate) =>
      wanted.test((candidate.innerText ?? '').trim()) || wanted.test(candidate.getAttribute('aria-label') ?? ''));
    if (node === undefined) return false;
    node.click();
    return true;
  }, pattern.source);
}

async function dismissOverlays(page: Page): Promise<void> {
  const gate = page.locator(GATE);
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    if (await gate.isVisible().catch(() => false)) {
      if (await tryDismissBootGate(page)) {
        await page.waitForTimeout(300);
        continue;
      }
      await page.waitForTimeout(500);
      continue;
    }
    const clicked = await page.evaluate(() => {
      const labels = ['继续', 'Continue', '先进入工作台', 'Enter the workbench anyway', '关闭', 'Close', '稍后配置', 'Set up later', 'Later'];
      const modal = [...document.querySelectorAll('[aria-modal="true"]')].find((node) => node.getClientRects().length > 0);
      if (modal === undefined) return false;
      const buttons = [...modal.querySelectorAll('button')];
      const button =
        buttons.find((node) => labels.includes((node.innerText ?? '').trim())) ??
        buttons.find((node) => /关闭|Close/u.test(node.getAttribute('aria-label') ?? ''));
      if (button === undefined) return false;
      button.click();
      return true;
    });
    if (!clicked) return;
    await page.waitForTimeout(400);
  }
  throw new Error('还有浮层没关掉');
}

function workbenchToggle(page: Page) {
  return page.locator('[role="switch"][aria-label*="@dsh-workbench/core"]').first();
}

async function openPlugins(page: Page): Promise<void> {
  await dismissOverlays(page);
  if (!(await clickByText(page, PLUGINS_TAB))) throw new Error('侧栏找不到「插件」入口');
  const toggle = workbenchToggle(page);
  const installed = page.getByRole('button', { name: '@dsh-workbench/core', exact: true }).first();
  await expect(installed.or(toggle)).toBeVisible({ timeout: 30_000 });
  if (!(await toggle.isVisible().catch(() => false))) await installed.click();
  await expect(toggle).toBeVisible({ timeout: 30_000 });
}

async function setWorkbenchEnabled(page: Page, enabled: boolean): Promise<void> {
  const clicked = await page.evaluate((want) => {
    const toggle = [...document.querySelectorAll('[role="switch"]')].find((node) =>
      (node.getAttribute('aria-label') ?? '').includes('@dsh-workbench/core'));
    if (toggle === undefined) return 'missing';
    if (toggle.getAttribute('aria-checked') === want) return 'already';
    (toggle as HTMLElement).click();
    return 'clicked';
  }, String(enabled));
  if (clicked === 'missing') throw new Error('插件页上没有工作台的开关');
  await expect.poll(async () => workbenchToggle(page).getAttribute('aria-checked').catch(() => null), { timeout: 60_000 })
    .toBe(String(enabled));
}

test('issue #11：插件页停用工作台后重启，dsh 仍然能启动', async () => {
  test.setTimeout(300_000);
  const browser = await launchBrowser();
  let firstPid: number | undefined;
  let secondPid: number | undefined;
  try {
    const first = await startWorkbench({
      home: HOME,
      profile: PROFILE,
      extraPlugins: [`link:${MODULE}`],
      devPlugin: false,
      opencli: true,
    });
    firstPid = first.pid;
    const booted = await openApp(browser, first);
    await expect(booted.page.getByText('工作台看板', { exact: true })).toBeVisible({ timeout: 90_000 });
    await dismissOverlays(booted.page);
    expect(patchText()).toContain('wb-hello');
    expect(rowDisabled('wb-hello'), '首启后工作台应把已装模块写进 profile patch').toBe(false);
    expect(patchText(), '首启就该给模块行加守卫').toContain('workbenchSeam');

    await openPlugins(booted.page);
    await expect(workbenchToggle(booted.page)).toHaveAttribute('aria-checked', 'true');
    await setWorkbenchEnabled(booted.page, false);
    await expect(booted.page.getByText('工作台看板', { exact: true })).toHaveCount(0, { timeout: 60_000 });
    expect(patchText(), '模块行应带着「没有执行缝就停掉」的守卫，而不是靠卸载时写 disabled: true').toContain('workbenchSeam');
    expect(rowDisabled('wb-hello')).toBe(false);

    await booted.page.context().close();
    await stopWorkbench(first.pid);
    firstPid = undefined;

    const second = await startWorkbench({
      home: HOME,
      profile: PROFILE,
      reuse: true,
      devPlugin: false,
      opencli: true,
    });
    secondPid = second.pid;
    const restarted = await openApp(browser, second);
    await dismissOverlays(restarted.page);
    await expect(restarted.page.locator('[data-dsh-boot]')).toHaveCount(0);
    await restarted.page.waitForTimeout(3000);
    const body = await restarted.page.locator('body').innerText();
    expect(body).not.toContain('Loading plugins');
    expect(body).not.toContain('Failed to load plugins');
    await expect(restarted.page.locator('[contenteditable="true"]').first()).toBeVisible({ timeout: 60_000 });
    await expect(restarted.page.getByText('工作台看板', { exact: true })).toHaveCount(0);
    const broken = restarted.messages.filter((message) => /did not activate|import failed|Failed to load plugins/u.test(message));
    expect(broken, `重启后仍有插件没激活：\n${broken.join('\n')}`).toEqual([]);

    await openPlugins(restarted.page);
    await expect(workbenchToggle(restarted.page)).toHaveAttribute('aria-checked', 'false');
    await setWorkbenchEnabled(restarted.page, true);
    await restarted.page.reload({ waitUntil: 'domcontentloaded' });
    await dismissOverlays(restarted.page);
    await expect(restarted.page.getByText('工作台看板', { exact: true })).toBeVisible({ timeout: 90_000 });
    await expect.poll(() => rowDisabled('wb-hello'), { timeout: 60_000 }).toBe(false);
  } finally {
    if (firstPid !== undefined) await stopWorkbench(firstPid).catch(() => undefined);
    if (secondPid !== undefined) await stopWorkbench(secondPid).catch(() => undefined);
    await browser.close();
  }
});

const MARKET_HOME = path.join(RUNTIME_DIR, 'dsh-home-market-residue');
const MARKET_PROFILE = 'market-residue';
const MARKET_PATCH = path.join(MARKET_HOME, 'profiles', MARKET_PROFILE, 'cordis.patch.yml');
const MARKET_STATE = path.join(MARKET_HOME, 'profiles', MARKET_PROFILE, '.dsh-market', 'state.json');

function marketPatchText(): string {
  return fs.readFileSync(MARKET_PATCH, 'utf8');
}

function simulateMarketDisable(): void {
  const text = marketPatchText().replace(/\s+$/u, '');
  fs.writeFileSync(MARKET_PATCH, `${text}\n- id: workbench\n  disabled: true\n`);
  fs.mkdirSync(path.dirname(MARKET_STATE), { recursive: true });
  fs.writeFileSync(MARKET_STATE, `${JSON.stringify({ disabled: ['@dsh-workbench/core'], groups: {}, groupOrder: [] })}\n`);
}

test('issue #11：插件市场那种「只停 entry」的残留状态，重启也不该卡', async () => {
  test.setTimeout(300_000);
  const browser = await launchBrowser();
  let firstPid: number | undefined;
  let secondPid: number | undefined;
  try {
    const first = await startWorkbench({
      home: MARKET_HOME,
      profile: MARKET_PROFILE,
      extraPlugins: [`link:${MODULE}`],
      devPlugin: false,
      opencli: true,
    });
    firstPid = first.pid;
    const booted = await openApp(browser, first);
    await expect(booted.page.getByText('工作台看板', { exact: true })).toBeVisible({ timeout: 90_000 });
    await dismissOverlays(booted.page);
    expect(marketPatchText(), '正常启动后模块行应带上「没有执行缝就停掉」的守卫').toContain('workbenchSeam');
    await booted.page.context().close();
    await stopWorkbench(first.pid);
    firstPid = undefined;

    simulateMarketDisable();

    const second = await startWorkbench({
      home: MARKET_HOME,
      profile: MARKET_PROFILE,
      reuse: true,
      devPlugin: false,
      opencli: true,
    });
    secondPid = second.pid;
    const restarted = await openApp(browser, second);
    await dismissOverlays(restarted.page);
    await expect(restarted.page.locator('[data-dsh-boot]')).toHaveCount(0);
    await restarted.page.waitForTimeout(3000);
    const body = await restarted.page.locator('body').innerText();
    expect(body).not.toContain('Loading plugins');
    expect(body).not.toContain('Failed to load plugins');
    await expect(restarted.page.locator('[contenteditable="true"]').first()).toBeVisible({ timeout: 60_000 });
    await expect(restarted.page.getByText('工作台看板', { exact: true })).toHaveCount(0);
    const broken = restarted.messages.filter((message) => /did not activate|import failed|Failed to load plugins/u.test(message));
    expect(broken, `市场停用后重启，模块行应该被守卫收掉：\n${broken.join('\n')}`).toEqual([]);
  } finally {
    if (firstPid !== undefined) await stopWorkbench(firstPid).catch(() => undefined);
    if (secondPid !== undefined) await stopWorkbench(secondPid).catch(() => undefined);
    await browser.close();
  }
});
