import { posix, win32 } from 'node:path';
import type { DesktopBrowserId } from '../../../contract/protocol/preflight-wake.js';
import type { HostOs } from '../../../contract/protocol/platform.js';
import { quoteShellArgFor } from '../ops/shell-text.js';

export interface BrowserSpec {
  readonly id: DesktopBrowserId;
  readonly label: string;
  readonly macProcess: string;
  readonly linuxBinary: string;
  readonly linuxProcess: string;
  readonly windowsRelative: readonly string[];
}

export interface BrowserCatalogEntry extends BrowserSpec {
  readonly windowsProcess: string;
  readonly frontAppNames: Partial<Record<HostOs, string>>;
}

export const BROWSER_CATALOG: readonly BrowserCatalogEntry[] = [
  {
    id: 'chrome',
    label: 'Google Chrome',
    macProcess: 'Google Chrome',
    linuxBinary: '/usr/bin/google-chrome',
    linuxProcess: 'chrome',
    windowsRelative: ['Google', 'Chrome', 'Application', 'chrome.exe'],
    windowsProcess: 'chrome.exe',
    frontAppNames: { darwin: 'Google Chrome', win32: 'Google Chrome', linux: 'google-chrome' },
  },
  {
    id: 'edge',
    label: 'Microsoft Edge',
    macProcess: 'Microsoft Edge',
    linuxBinary: '/usr/bin/microsoft-edge',
    linuxProcess: 'msedge',
    windowsRelative: ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
    windowsProcess: 'msedge.exe',
    frontAppNames: { darwin: 'Microsoft Edge', win32: 'Microsoft Edge' },
  },
  {
    id: 'brave',
    label: 'Brave Browser',
    macProcess: 'Brave Browser',
    linuxBinary: '/usr/bin/brave-browser',
    linuxProcess: 'brave',
    windowsRelative: ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
    windowsProcess: 'brave.exe',
    frontAppNames: { darwin: 'Brave Browser', win32: 'Brave Browser', linux: 'brave-browser' },
  },
  {
    id: 'chromium',
    label: 'Chromium',
    macProcess: 'Chromium',
    linuxBinary: '/usr/bin/chromium',
    linuxProcess: 'chromium',
    windowsRelative: ['Chromium', 'Application', 'chrome.exe'],
    windowsProcess: 'chromium.exe',
    frontAppNames: { darwin: 'Chromium', win32: 'Chromium', linux: 'chromium' },
  },
  {
    id: 'vivaldi',
    label: 'Vivaldi',
    macProcess: 'Vivaldi',
    linuxBinary: '/usr/bin/vivaldi',
    linuxProcess: 'vivaldi-bin',
    windowsRelative: ['Vivaldi', 'Application', 'vivaldi.exe'],
    windowsProcess: 'vivaldi.exe',
    frontAppNames: { win32: 'Vivaldi', linux: 'vivaldi' },
  },
];

export const BROWSER_SPECS: readonly BrowserSpec[] = BROWSER_CATALOG.map(
  ({ id, label, macProcess, linuxBinary, linuxProcess, windowsRelative }) => ({
    id,
    label,
    macProcess,
    linuxBinary,
    linuxProcess,
    windowsRelative,
  }),
);

const FRONT_APP_ORDER: Readonly<Record<HostOs, readonly DesktopBrowserId[]>> = {
  darwin: ['chrome', 'chromium', 'edge', 'brave'],
  win32: ['chrome', 'edge', 'brave', 'vivaldi', 'chromium'],
  linux: ['chrome', 'chromium', 'brave', 'vivaldi'],
  other: [],
};

function catalogEntryOf(id: DesktopBrowserId): BrowserCatalogEntry {
  return BROWSER_CATALOG.find((one) => one.id === id) ?? BROWSER_CATALOG[0]!;
}

export function browserInstallCandidates(
  id: DesktopBrowserId,
  platform: HostOs,
  options: { readonly env: NodeJS.ProcessEnv; readonly home: string },
): readonly string[] {
  const spec = catalogEntryOf(id);
  if (platform === 'darwin') {
    return [`/Applications/${spec.label}.app`, posix.join(options.home, 'Applications', `${spec.label}.app`)];
  }
  if (platform === 'linux') return [spec.linuxBinary];
  if (platform === 'win32') {
    const programFiles = options.env.ProgramFiles ?? options.env.PROGRAMFILES ?? 'C:\\Program Files';
    const programFilesX86 = options.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const localAppData = options.env.LOCALAPPDATA ?? win32.join(options.home, 'AppData', 'Local');
    const bases =
      id === 'edge' || id === 'chrome' || id === 'brave'
        ? [programFiles, programFilesX86, localAppData]
        : [localAppData, programFiles];
    return bases.map((base) => win32.join(base, ...spec.windowsRelative));
  }
  return [];
}

export interface BrowserProcessSpec {
  readonly command: string;
  idsOf(stdout: string): DesktopBrowserId[];
}

export function browserProcessOf(platform: HostOs): BrowserProcessSpec | undefined {
  if (platform === 'darwin' || platform === 'linux') {
    const names = BROWSER_CATALOG.map((spec) =>
      quoteShellArgFor(platform === 'darwin' ? spec.macProcess : spec.linuxProcess, platform),
    );
    return {
      command: `pgrep -lx ${names.join(' ')}`,
      idsOf(stdout) {
        const found: DesktopBrowserId[] = [];
        for (const line of stdout.split('\n')) {
          const match = /^\s*\d+\s+(.+?)\s*$/.exec(line);
          const name = match?.[1];
          if (name === undefined) continue;
          const spec = BROWSER_CATALOG.find((item) => item.macProcess === name || item.linuxProcess === name);
          if (spec !== undefined && !found.includes(spec.id)) found.push(spec.id);
        }
        return found;
      },
    };
  }
  if (platform === 'win32') {
    return {
      command: 'tasklist /FO CSV /NH',
      idsOf(stdout) {
        const found: DesktopBrowserId[] = [];
        for (const line of stdout.split('\n')) {
          const name = /^"([^"]+)"/.exec(line)?.[1]?.toLowerCase();
          if (name === undefined) continue;
          const spec = BROWSER_CATALOG.find((item) => item.windowsProcess === name);
          if (spec !== undefined) found.push(spec.id);
        }
        return [...new Set(found)];
      },
    };
  }
  return undefined;
}

const BROWSER_APP_NAMES: readonly string[] = [
  ...new Set(
    BROWSER_CATALOG.flatMap((spec) => [
      spec.id,
      spec.label,
      spec.macProcess,
      spec.linuxProcess,
      spec.windowsProcess,
      ...Object.values(spec.frontAppNames),
    ]).map((name) => name.toLowerCase()),
  ),
];

export function browserAppNamesOf(platform: HostOs): readonly string[] {
  return FRONT_APP_ORDER[platform]
    .map((id) => catalogEntryOf(id).frontAppNames[platform])
    .filter((name): name is string => name !== undefined);
}

export function isBrowserAppName(app: string): boolean {
  const lower = app.toLowerCase();
  return BROWSER_APP_NAMES.some((name) => lower.includes(name));
}

export interface BrowserLaunchSpec {
  readonly command: string;
  readonly probe?: string;
}

export function browserLaunchOf(
  id: DesktopBrowserId,
  platform: HostOs,
  target: {
    readonly appPath: string;
    readonly executable: string | undefined;
    readonly linuxBinary: string;
    readonly url?: string;
  },
): BrowserLaunchSpec | undefined {
  const page = target.url === undefined ? '' : ` ${quoteShellArgFor(target.url, platform)}`;
  if (platform === 'darwin') {
    return { command: `open -g -j -a ${quoteShellArgFor(target.appPath, 'darwin')}${page}` };
  }
  if (platform === 'linux') {
    const binary = quoteShellArgFor(target.linuxBinary, 'linux');
    return {
      probe: `command -v ${quoteShellArgFor('setsid', 'linux')}`,
      command:
        target.url === undefined
          ? `setsid ${binary} --no-startup-window >/dev/null 2>&1 < /dev/null &`
          : `setsid ${binary} ${quoteShellArgFor(target.url, 'linux')} >/dev/null 2>&1 < /dev/null &`,
    };
  }
  if (platform === 'win32') {
    if (target.executable === undefined) return undefined;
    return { command: `cmd /d /s /c start "" ${quoteShellArgFor(target.executable, 'win32')}${page}` };
  }
  return undefined;
}

export function browserWakeSupportedOf(platform: HostOs): boolean {
  return platform === 'darwin' || platform === 'linux' || platform === 'win32';
}

export function browserExecutableOf(
  id: DesktopBrowserId,
  platform: HostOs,
  options: { readonly env: NodeJS.ProcessEnv; readonly home: string; readonly exists: (path: string) => boolean },
): string | undefined {
  if (platform !== 'win32') return undefined;
  return browserInstallCandidates(id, 'win32', { env: options.env, home: options.home }).find((path) =>
    options.exists(path),
  );
}
