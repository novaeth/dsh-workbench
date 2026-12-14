import {
  chromium,
  test as base,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { copyFirst } from '../lib/copy.js';
import { resolveChromeExecutable } from '../lib/chrome.js';
import { readRuntime, REPORTS_DIR } from '../lib/runtime.js';
import { openAddDialog, waitEntry, waitForShell } from '../lib/assertions.js';
import type { ConsoleMessage, E2ERuntime, SceneInfo } from '../lib/types.js';

interface ConsoleErrors {
  readonly messages: ConsoleMessage[];
  readonly clear: () => void;
}

export interface SceneOptions {
  readonly faults?: Readonly<Record<string, unknown>>;
  readonly quiet?: boolean;
}

interface WorkbenchControl {
  readonly setScene: (id: string, options?: SceneOptions) => Promise<void>;
}

interface E2EFixtures {
  readonly runtime: E2ERuntime;
  readonly appBrowser: Browser;
  readonly appContext: BrowserContext;
  readonly appPage: Page;
  readonly consoleErrors: ConsoleErrors;
  readonly workbench: WorkbenchControl;
  readonly setScene: (scene: SceneInfo, options?: SceneOptions) => Promise<void>;
  readonly sceneReset: void;
}

const SWITCH_TIMEOUT_MS = 12_000;

const HOST_LOST = /Failed to fetch|NetworkError|Target closed|页面 file:/u;
let hostLost = false;

async function withDeadline<T>(run: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`切场景超时（${String(ms)}ms）`)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function switchOnPage(page: Page, id: string, attempts: number, options?: SceneOptions): Promise<string> {
  let last = '';
  let reloaded = false;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const result = await withDeadline(
        page.evaluate(
          async ({ scene, timeoutMs, extra }: { readonly scene: string; readonly timeoutMs: number; readonly extra?: SceneOptions }) => {
            const response = await fetch('/workbench/api/__fixture/scene', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ scene, ...(extra ?? {}) }),
              signal: AbortSignal.timeout(timeoutMs),
            });
            const text = await response.text();
            if (!response.ok) return { ok: false, http: response.status, body: text.slice(0, 200) };
            return JSON.parse(text) as { ok?: unknown; error?: unknown };
          },
          { scene: id, timeoutMs: SWITCH_TIMEOUT_MS, extra: options },
        ),
        SWITCH_TIMEOUT_MS + 3_000,
      );
      if (result.ok === true) return '';
      last = JSON.stringify(result).slice(0, 300);
    } catch (error) {
      last = `${String(error).slice(0, 300)}（页面 ${page.url()}）`;
      if (HOST_LOST.test(last)) hostLost = true;
      if (!reloaded) {
        reloaded = true;
        await page.reload({ waitUntil: 'domcontentloaded' }).catch((reloadError: unknown) => {
          last = `${last}；重载也失败：${String(reloadError).slice(0, 200)}`;
        });
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return last;
}

function slugOf(testInfoTitlePath: readonly string[]): string {
  return testInfoTitlePath.join('-').replace(/[^a-zA-Z0-9_-]+/gu, '_').slice(0, 120) || 'e2e';
}

function isWorkbenchPage(page: Page): boolean {
  const url = page.url();
  return !url.startsWith('devtools://') && !url.includes('welcome.html');
}

async function workbenchPage(context: BrowserContext): Promise<Page> {
  const until = Date.now() + 15_000;
  for (;;) {
    const found = context.pages().find(isWorkbenchPage);
    if (found !== undefined) return found;
    if (Date.now() > until) {
      throw new Error(`Desktop 没有工作台页面（只有 ${context.pages().map((one) => one.url()).join('、') || '空'}）`);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

export async function reloadWorkbench(page: Page, runtime: E2ERuntime): Promise<void> {
  if (runtime.target === 'desktop') {
    await page.reload({ waitUntil: 'domcontentloaded' });
    return;
  }
  await page.goto(`${runtime.baseUrl}/`, { waitUntil: 'domcontentloaded' });
}

export const test = base.extend<E2EFixtures>({
  // eslint-disable-next-line no-empty-pattern
  runtime: async ({}, provide) => {
    await provide(readRuntime());
  },

  appBrowser: async ({ runtime }, provide) => {
    const browser = runtime.target === 'desktop'
      ? await chromium.connectOverCDP(runtime.cdpUrl ?? 'http://127.0.0.1:9222')
      : await chromium.launch({
        executablePath: runtime.chromeExecutable ?? resolveChromeExecutable(),
        headless: process.env.WB_E2E_HEADFUL !== '1',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      });
    await provide(browser);
    await browser.close();
  },

  appContext: async ({ appBrowser, runtime }, provide, testInfo) => {
    if (runtime.target === 'desktop') {
      const context = appBrowser.contexts()[0];
      if (context === undefined) throw new Error('Desktop 没有可用的浏览器上下文');
      await provide(context);
      return;
    }
    const context = await appBrowser.newContext({
      baseURL: runtime.baseUrl,
      storageState: runtime.storageState,
      locale: 'zh-CN',
      viewport: { width: 1440, height: 900 },
    });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    await provide(context);
    const failed = testInfo.status === 'failed' || testInfo.status === 'timedOut' || testInfo.status === 'interrupted';
    if (failed) {
      const tracePath = path.join(REPORTS_DIR, 'traces', `${slugOf(testInfo.titlePath)}.zip`);
      mkdirSync(path.dirname(tracePath), { recursive: true });
      await context.tracing.stop({ path: tracePath }).catch((error: unknown) => {
        console.warn('[e2e] trace 没写成', error);
      });
      await testInfo.attach('trace', { path: tracePath, contentType: 'application/zip' }).catch((error: unknown) => {
        console.warn('[e2e] trace 没挂上', error);
      });
    } else {
      await context.tracing.stop().catch((error: unknown) => {
        console.warn('[e2e] trace 没收好', error);
      });
    }
    await context.close();
  },

  appPage: async ({ appContext, runtime }, provide, testInfo) => {
    const page = runtime.target === 'desktop' ? await workbenchPage(appContext) : await appContext.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' }).catch((error: unknown) => {
      console.warn('[e2e] 关动画没设上', error);
    });
    await provide(page);
    const failed = testInfo.status === 'failed' || testInfo.status === 'timedOut' || testInfo.status === 'interrupted';
    if (failed) {
      const screenshotPath = path.join(REPORTS_DIR, 'screenshots', `${slugOf(testInfo.titlePath)}.png`);
      mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true }).catch((error: unknown) => {
        console.warn('[e2e] 截图没写成', error);
      });
      await testInfo.attach('screenshot', { path: screenshotPath, contentType: 'image/png' }).catch((error: unknown) => {
        console.warn('[e2e] 截图没挂上', error);
      });
      const body = await page.locator('body').innerText().catch(() => '');
      await testInfo.attach('body', { body, contentType: 'text/plain' }).catch((error: unknown) => {
        console.warn('[e2e] 正文没挂上', error);
      });
    }
    if (runtime.target !== 'desktop') await page.close();
  },

  consoleErrors: async ({ appPage }, provide) => {
    const messages: ConsoleMessage[] = [];
    const onConsole = (message: import('@playwright/test').ConsoleMessage): void => {
      if (message.type() === 'error') {
        messages.push({ kind: 'console', text: message.text(), location: message.location().url });
      }
    };
    const onPageError = (error: Error): void => {
      messages.push({ kind: 'pageerror', text: error.message });
    };
    appPage.on('console', onConsole);
    appPage.on('pageerror', onPageError);
    await provide({ messages, clear: () => { messages.length = 0; } });
    appPage.off('console', onConsole);
    appPage.off('pageerror', onPageError);
  },

  workbench: async ({ appContext, appPage, runtime }, provide) => {
    const setScene = async (id: string, options?: SceneOptions): Promise<void> => {
      if (runtime.target === 'desktop') {
        const last = await switchOnPage(appPage, id, 30, options);
        if (last === '') return;
        throw new Error(`切场景失败 ${id}：${last}`);
      }
      const response = await appContext.request.post('/workbench/api/__fixture/scene', {
        data: { scene: id, ...(options ?? {}) },
      });
      if (!response.ok()) {
        throw new Error(`切场景失败 ${id}：HTTP ${String(response.status())} ${(await response.text()).slice(0, 500)}`);
      }
      const result = (await response.json()) as { ok?: unknown; error?: unknown };
      if (result.ok !== true) throw new Error(`切场景失败 ${id}：${JSON.stringify(result).slice(0, 500)}`);
    };
    await provide({ setScene });
  },

  setScene: async ({ runtime, appPage, workbench, consoleErrors }, provide, testInfo) => {
    const run = async (scene: SceneInfo, options?: SceneOptions): Promise<void> => {
      testInfo.skip(hostLost, '夹具宿主失联：后面的场景不再逐条超时');
      consoleErrors.clear();
      await workbench.setScene(scene.id, options);
      await reloadWorkbench(appPage, runtime);
      await waitForShell(appPage, scene);
      if (scene.group === '添加模块') await openAddDialog(appPage);
      if (scene.group === '长任务') {
        const newSession = appPage.getByRole('button', { name: /新会话/u }).first();
        if (await newSession.isVisible().catch(() => false)) await newSession.click();
      }
    };
    await provide(run);
  },

  sceneReset: [
    async ({ runtime, appPage, workbench }, provide) => {
      await provide();
      try {
        await workbench.setScene('real');
        await reloadWorkbench(appPage, runtime);
        await waitEntry(appPage, appPage.locator(`nav[aria-label="${copyFirst('panels.label')}"]`));
        await appPage.locator(`nav[aria-label="${copyFirst('panels.label')}"]`).waitFor({ state: 'visible', timeout: 15_000 });
      } catch (error) {
        console.warn('[e2e] 重置到 real 失败', error);
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
