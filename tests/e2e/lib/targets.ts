import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { dismissOnboarding, dismissWelcomeNotice, tryDismissBootGate } from './assertions.js';
import { copyFirst } from './copy.js';
import { resolveChromeExecutable } from './chrome.js';
import { startWorkbench } from './profile.js';
import {
  ensureRuntimeDir,
  storageFile,
  writeRuntime,
  writeScenes,
} from './runtime.js';
import type { E2ERuntime, SceneInfo } from './types.js';

type TargetName = E2ERuntime['target'];

function targetName(): TargetName {
  const value = (process.env.WB_E2E_TARGET ?? 'web').trim();
  if (value === 'web' || value === 'attach' || value === 'desktop') return value;
  throw new Error(`WB_E2E_TARGET 只能是 web/attach/desktop，收到：${value}`);
}

function launchArgs(): string[] {
  return ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'];
}

async function launchBrowser(executablePath: string | undefined): Promise<Browser> {
  return chromium.launch({
    executablePath,
    headless: process.env.WB_E2E_HEADFUL !== '1',
    args: launchArgs(),
  });
}

async function scenesViaContext(context: BrowserContext, baseUrl: string, token = ''): Promise<SceneInfo[]> {
  const query = token === '' ? '' : `?token=${encodeURIComponent(token)}`;
  const response = await context.request.get(`${baseUrl}/workbench/api/__fixture/scenes${query}`);
  if (!response.ok()) {
    throw new Error(`读场景清单失败：HTTP ${String(response.status())} ${(await response.text()).slice(0, 500)}`);
  }
  const payload = (await response.json()) as { ok?: unknown; scenes?: unknown };
  if (payload.ok !== true || !Array.isArray(payload.scenes)) {
    throw new Error(`场景清单形状不对：${JSON.stringify(payload).slice(0, 500)}`);
  }
  return payload.scenes as SceneInfo[];
}

async function waitForStartup(page: Page): Promise<void> {
  const gate = page.locator(`[aria-modal="true"][aria-label="${copyFirst('env.title')}"]`);
  const panel = page.locator(`nav[aria-label="${copyFirst('panels.label')}"]`);
  try {
    await panel.waitFor({ state: 'visible', timeout: 60_000 });
  } catch (error) {
    const body = await page.locator('body').innerText().catch(() => '');
    console.error(`[e2e] 启动页没有出现（url=${page.url()}）：${body.slice(0, 2000)}`);
    throw error;
  }
  const until = Date.now() + 180_000;
  while (Date.now() < until) {
    if (!(await gate.isVisible().catch(() => false))) {
      await dismissWelcomeNotice(page);
      await dismissOnboarding(page);
      return;
    }
    if (await tryDismissBootGate(page)) {
      await dismissWelcomeNotice(page);
      await dismissOnboarding(page);
      return;
    }
    await page.waitForTimeout(500);
  }
  const body = await page.locator('body').innerText().catch(() => '');
  throw new Error(`工作台启动页没有完成：${body.slice(0, 800)}`);
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (value === undefined || value === '') throw new Error(`缺少环境变量 ${name}`);
  return value;
}

async function prepareWeb(): Promise<void> {
  const started = await startWorkbench();
  const executable = resolveChromeExecutable();
  const browser = await launchBrowser(executable);
  try {
    const context = await browser.newContext({ locale: 'zh-CN' });
    const page = await context.newPage();
    const diagnostics: string[] = [];
    page.on('console', (message) => diagnostics.push(`console ${message.type()}: ${message.text()}`));
    page.on('pageerror', (error) => diagnostics.push(`pageerror: ${error.message}`));
    await page.goto(started.loginUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(
      (url) => url.origin === started.baseUrl && !url.searchParams.has('token'),
      { timeout: 30_000 },
    ).catch(() => undefined);
    try {
      await waitForStartup(page);
    } catch (error) {
      console.error(diagnostics.slice(-80).join('\n'));
      throw error;
    }
    const scenes = await scenesViaContext(context, started.baseUrl);
    await context.storageState({ path: storageFile });
    writeRuntime({
      target: 'web',
      baseUrl: started.baseUrl,
      storageState: storageFile,
      chromeExecutable: executable,
      managedPid: started.pid,
      logFile: started.logFile,
    });
    writeScenes(scenes);
  } finally {
    await browser.close();
  }
}

async function prepareAttach(): Promise<void> {
  const baseUrl = requireEnv('WB_BASE_URL');
  const loginUrl = process.env.WB_LOGIN_URL?.trim();
  const providedState = process.env.WB_STORAGE_STATE?.trim();
  const executable = resolveChromeExecutable();
  const browser = await launchBrowser(executable);
  try {
    const context = await browser.newContext({
      locale: 'zh-CN',
      ...(providedState === undefined || providedState === '' ? {} : { storageState: providedState }),
    });
    if (loginUrl !== undefined && loginUrl !== '') {
      const page = await context.newPage();
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(
        (url) => url.origin === new URL(baseUrl).origin && !url.searchParams.has('token'),
        { timeout: 30_000 },
      ).catch(() => undefined);
      await context.storageState({ path: storageFile });
    }
    const scenes = await scenesViaContext(context, baseUrl);
    writeRuntime({
      target: 'attach',
      baseUrl,
      storageState: loginUrl !== undefined && loginUrl !== '' ? storageFile : providedState,
      chromeExecutable: executable,
    });
    writeScenes(scenes);
  } finally {
    await browser.close();
  }
}

async function prepareDesktop(): Promise<void> {
  const cdpUrl = process.env.WB_CDP_WS?.trim() || process.env.WB_CDP_URL?.trim() || 'http://127.0.0.1:9222';
  const browser = await chromium.connectOverCDP(cdpUrl);
  try {
    const context = browser.contexts()[0];
    if (context === undefined) throw new Error('Desktop 没有可用的浏览器上下文');
    const appPage = (): Page | undefined =>
      context.pages().find((one) => !one.url().startsWith('devtools://') && !one.url().includes('welcome.html'));
    let page = appPage();
    if (page === undefined) {
      const until = Date.now() + 180_000;
      while (Date.now() < until && page === undefined) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        page = appPage();
      }
    }
    if (page === undefined) throw new Error('Desktop 没有工作台页面（只剩欢迎页）');
    await waitForStartup(page);
    const hostUrl = process.env.WB_BASE_URL?.trim();
    if (hostUrl === undefined || hostUrl === '') throw new Error('Desktop 缺少 WB_BASE_URL');
    const login = new URL(hostUrl);
    const scenes = await page.evaluate(async () => {
      const until = Date.now() + 120_000;
      let last = '';
      while (Date.now() < until) {
        const response = await fetch('/workbench/api/__fixture/scenes');
        if (response.ok) {
          const payload = await response.json() as { ok?: unknown; scenes?: unknown };
          if (payload.ok !== true || !Array.isArray(payload.scenes)) throw new Error('场景清单形状不对');
          return payload.scenes as SceneInfo[];
        }
        last = `HTTP ${String(response.status)} ${(await response.text()).slice(0, 200)}`;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      throw new Error(`读场景清单失败：${last}`);
    });
    writeRuntime({
      target: 'desktop',
      baseUrl: login.origin,
      cdpUrl,
      chromeExecutable: process.env.WB_CHROME_EXECUTABLE?.trim(),
    });
    writeScenes(scenes);
  } finally {
    await browser.close();
  }
}

export async function prepareRuntime(): Promise<void> {
  ensureRuntimeDir();
  const target = targetName();
  if (target === 'web') {
    await prepareWeb();
    return;
  }
  if (target === 'attach') {
    await prepareAttach();
    return;
  }
  await prepareDesktop();
}
