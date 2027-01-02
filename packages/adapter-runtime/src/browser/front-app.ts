import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import {
  activateAppCommand,
  bringBackCommand,
  browserAppNamesOf,
  frontAppCommand,
  frontAppOf,
  hostOsOf,
  isBrowserAppName,
} from '@dsh-workbench/shared/host-internal/platform';
import { noWrite } from '@dsh-workbench/shared/host-internal/seam';
import { backgroundLine, opencliResultOf, opencliRuntimeOf, sessionDialectOf } from '../cli/index.js';
import { looseRecordOrUndefined } from '@dsh-workbench/shared/host-internal/guards';

const TIMEOUT_MS = 5000;

interface FocusedChromeTab {
  readonly windowId: number;
  readonly tabId: number;
}

export interface FrontApp {
  frontAppNow(seam: Seam, platform?: HostOs): Promise<string | undefined>;
  raiseBrowser(seam: Seam, platform?: HostOs): Promise<boolean>;
  bringBackWindow(seam: Seam, app: string, platform?: HostOs): Promise<boolean>;
  rememberFrontApp(seam: Seam, command: string, platform?: HostOs): Promise<string | undefined>;
  restoreFocus(seam: Seam, command: string, app: string, platform?: HostOs): Promise<boolean>;
}

export function createFrontApp(): FrontApp {
  let focusedTab: FocusedChromeTab | undefined;

  async function runFrontApp(
    seam: Seam,
    command: string | undefined,
  ): Promise<{ readonly stdout: string; readonly ok: boolean } | undefined> {
    if (command === undefined) return undefined;
    const result = await seam
      .run({ command, intent: noWrite(), retry: 'safe', timeoutMs: TIMEOUT_MS, bestEffort: true })
      .catch(() => undefined);
    if (result === undefined || result.timedOut) return undefined;
    return { stdout: result.stdout, ok: result.exitCode === 0 };
  }

  async function frontAppNow(seam: Seam, platform: HostOs = hostOsOf()): Promise<string | undefined> {
    const run = await runFrontApp(seam, frontAppCommand(platform));
    return run === undefined ? undefined : frontAppOf(run.stdout, platform);
  }

  async function raiseBrowser(seam: Seam, platform: HostOs = hostOsOf()): Promise<boolean> {
    for (const name of browserAppNamesOf(platform)) {
      const command = activateAppCommand(name, platform);
      if (command === undefined) return false;
      const run = await runFrontApp(seam, command);
      if (run?.ok === true) return true;
    }
    return false;
  }

  async function bringBackWindow(
    seam: Seam,
    app: string,
    platform: HostOs = hostOsOf(),
  ): Promise<boolean> {
    const run = await runFrontApp(seam, bringBackCommand(app, platform));
    return run?.ok === true;
  }

  async function chromeCall(seam: Seam, command: string, method: string, args: string): Promise<unknown> {
    const result = await seam
      .run({
        command: backgroundLine(
          command,
          ['browser', 'workbench-probe', 'chrome', 'call', method, args],
          { dialect: sessionDialectOf(opencliRuntimeOf().report.cli) },
        ),
        intent: noWrite(),
        timeoutMs: 10_000,
        bestEffort: true,
      })
      .catch(() => undefined);
    if (result === undefined || result.timedOut || result.exitCode !== 0) return undefined;
    try {
      const data = opencliResultOf(result.stdout);
      return looseRecordOrUndefined(data);
    } catch {
      return undefined;
    }
  }

  function numberField(value: unknown, key: string): number | undefined {
    if (typeof value !== 'object' || value === null) return undefined;
    const found = (value as Record<string, unknown>)[key];
    return typeof found === 'number' && Number.isInteger(found) ? found : undefined;
  }

  async function captureFocusedTab(seam: Seam, command: string): Promise<void> {
    const windows = await chromeCall(seam, command, 'windows.getAll', '[]');
    if (!Array.isArray(windows)) return;
    const focused = windows.find((one) => {
      if (typeof one !== 'object' || one === null) return false;
      return (one as Record<string, unknown>)['focused'] === true;
    });
    const windowId = numberField(focused, 'id');
    if (windowId === undefined) return;
    const tabs = await chromeCall(seam, command, 'tabs.query', JSON.stringify([{ windowId, active: true }]));
    if (!Array.isArray(tabs) || tabs.length === 0) return;
    const tabId = numberField(tabs[0], 'id');
    if (tabId === undefined) return;
    focusedTab = { windowId, tabId };
  }

  async function rememberFrontApp(
    seam: Seam,
    command: string,
    platform: HostOs = hostOsOf(),
  ): Promise<string | undefined> {
    const app = await frontAppNow(seam, platform);
    if (app !== undefined && isBrowserAppName(app)) await captureFocusedTab(seam, command);
    return app;
  }

  async function restoreFocus(
    seam: Seam,
    command: string,
    app: string,
    platform: HostOs = hostOsOf(),
  ): Promise<boolean> {
    const saved = focusedTab;
    if (saved !== undefined && isBrowserAppName(app)) {
      const activated = await chromeCall(seam, command, 'tabs.update', JSON.stringify([saved.tabId, { active: true }]));
      const raised = await chromeCall(
        seam,
        command,
        'windows.update',
        JSON.stringify([saved.windowId, { focused: true }]),
      );
      if (activated !== undefined || raised !== undefined) return true;
    }
    return bringBackWindow(seam, app, platform);
  }

  return { frontAppNow, raiseBrowser, bringBackWindow, rememberFrontApp, restoreFocus };
}
