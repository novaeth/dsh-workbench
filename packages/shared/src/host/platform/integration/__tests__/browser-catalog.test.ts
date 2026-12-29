import { win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BROWSER_CATALOG,
  browserAppNamesOf,
  browserExecutableOf,
  browserInstallCandidates,
  browserLaunchOf,
  browserProcessOf,
  isBrowserAppName,
} from '../browser-catalog.js';

type BrowserId = 'chrome' | 'edge' | 'brave' | 'chromium' | 'vivaldi';
type MatrixOs = 'darwin' | 'linux' | 'win32';

interface BrowserIdentity {
  readonly id: BrowserId;
  readonly label: string;
  readonly macProcess: string;
  readonly linuxBinary: string;
  readonly linuxProcess: string;
  readonly windowsRelative: readonly string[];
  readonly windowsProcess: string;
  readonly frontAppNames: Partial<Record<MatrixOs, string>>;
}

const IDENTITY_MATRIX: readonly BrowserIdentity[] = [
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

describe('浏览器身份表', () => {
  it('五个浏览器的身份齐全，进程与前台名单从表派生', () => {
    expect(BROWSER_CATALOG).toEqual(IDENTITY_MATRIX);
    expect(browserAppNamesOf('darwin')).toEqual(['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser']);
    expect(browserAppNamesOf('win32')).toEqual([
      'Google Chrome',
      'Microsoft Edge',
      'Brave Browser',
      'Vivaldi',
      'Chromium',
    ]);
    expect(browserAppNamesOf('linux')).toEqual(['google-chrome', 'chromium', 'brave-browser', 'vivaldi']);
    expect(browserAppNamesOf('other')).toEqual([]);
  });

  it('三 OS × 五浏览器的安装候选与可执行文件都按表派生', () => {
    const env = {
      ProgramFiles: win32.join('C:', 'Program Files'),
      'ProgramFiles(x86)': win32.join('C:', 'Program Files (x86)'),
      LOCALAPPDATA: win32.join('C:', 'Users', 'me', 'AppData', 'Local'),
    };
    const home = win32.join('C:', 'Users', 'me');
    for (const spec of IDENTITY_MATRIX) {
      expect(browserInstallCandidates(spec.id, 'darwin', { env: {}, home: '/Users/me' })).toEqual([
        `/Applications/${spec.label}.app`,
        `/Users/me/Applications/${spec.label}.app`,
      ]);
      expect(browserInstallCandidates(spec.id, 'linux', { env: {}, home: '/home/me' })).toEqual([spec.linuxBinary]);
      const bases =
        spec.id === 'edge' || spec.id === 'chrome' || spec.id === 'brave'
          ? [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
          : [env.LOCALAPPDATA, env.ProgramFiles];
      const expectedWindows = bases.map((base) => win32.join(base, ...spec.windowsRelative));
      expect(browserInstallCandidates(spec.id, 'win32', { env, home })).toEqual(expectedWindows);
      for (const platform of ['darwin', 'linux', 'win32'] as const) {
        if (platform === 'win32') {
          const found = expectedWindows[1];
          expect(
            browserExecutableOf(spec.id, platform, {
              env,
              home,
              exists: (path) => path === found,
            }),
          ).toBe(found);
        } else {
          expect(
            browserExecutableOf(spec.id, platform, { env: {}, home: '/x', exists: () => true }),
          ).toBeUndefined();
        }
      }
    }
  });

  it('三 OS × 五浏览器的进程识别取自表', () => {
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      const spec = browserProcessOf(platform);
      expect(spec).toBeDefined();
      const names = IDENTITY_MATRIX.map((one) =>
        platform === 'darwin' ? one.macProcess : platform === 'linux' ? one.linuxProcess : one.windowsProcess,
      );
      if (platform !== 'win32') {
        for (const name of names) expect(spec?.command).toContain(name);
      }
      const stdout =
        platform === 'win32'
          ? names.map((name, index) => `"${name}","${String(index)}"`).join('\n')
          : names.map((name, index) => `${String(index + 1)} ${name}`).join('\n');
      expect(spec?.idsOf(stdout)).toEqual(IDENTITY_MATRIX.map((one) => one.id));
    }
  });

  it('三 OS 前台名单与 isBrowserAppName 都从表派生', () => {
    const expectedNames = {
      darwin: ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'],
      win32: ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Vivaldi', 'Chromium'],
      linux: ['google-chrome', 'chromium', 'brave-browser', 'vivaldi'],
    } as const;
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      expect(browserAppNamesOf(platform)).toEqual(expectedNames[platform]);
      for (const spec of IDENTITY_MATRIX) {
        const name = spec.frontAppNames[platform];
        expect(browserAppNamesOf(platform).includes(name ?? '')).toBe(name !== undefined);
      }
    }
    const names = IDENTITY_MATRIX.flatMap((spec) => [
      spec.id,
      spec.label,
      spec.macProcess,
      spec.linuxProcess,
      spec.windowsProcess,
      ...Object.values(spec.frontAppNames).filter((name): name is string => name !== undefined),
    ]);
    for (const name of names) expect(isBrowserAppName(name)).toBe(true);
    for (const name of ['Finder', 'Safari', 'Firefox', 'firefox.exe', 'notepad.exe', '']) {
      expect(isBrowserAppName(name)).toBe(false);
    }
    expect(isBrowserAppName('My Chrome Wrapper')).toBe(true);
    expect(isBrowserAppName('msedge')).toBe(true);
    expect(isBrowserAppName('vivaldi-bin')).toBe(true);
  });

  it('三 OS × 五浏览器的启动命令都按表派生', () => {
    const page = 'https://example.test/page';
    for (const spec of IDENTITY_MATRIX) {
      const appPath = `/Applications/${spec.label}.app`;
      expect(
        browserLaunchOf(spec.id, 'darwin', {
          appPath,
          executable: undefined,
          linuxBinary: spec.linuxBinary,
        }),
      ).toEqual({ command: `open -g -j -a '${appPath}'` });
      expect(
        browserLaunchOf(spec.id, 'darwin', {
          appPath,
          executable: undefined,
          linuxBinary: spec.linuxBinary,
          url: page,
        }),
      ).toEqual({ command: `open -g -j -a '${appPath}' '${page}'` });
      expect(
        browserLaunchOf(spec.id, 'linux', {
          appPath: '',
          executable: undefined,
          linuxBinary: spec.linuxBinary,
        }),
      ).toEqual({
        probe: `command -v 'setsid'`,
        command: `setsid '${spec.linuxBinary}' --no-startup-window >/dev/null 2>&1 < /dev/null &`,
      });
      expect(
        browserLaunchOf(spec.id, 'linux', {
          appPath: '',
          executable: undefined,
          linuxBinary: spec.linuxBinary,
          url: page,
        }),
      ).toEqual({
        probe: `command -v 'setsid'`,
        command: `setsid '${spec.linuxBinary}' '${page}' >/dev/null 2>&1 < /dev/null &`,
      });
      const executable = win32.join('C:', 'Program Files', ...spec.windowsRelative);
      expect(
        browserLaunchOf(spec.id, 'win32', {
          appPath: '',
          executable,
          linuxBinary: '',
        }),
      ).toEqual({ command: `cmd /d /s /c start "" '${executable}'` });
      expect(
        browserLaunchOf(spec.id, 'win32', {
          appPath: '',
          executable,
          linuxBinary: '',
          url: page,
        }),
      ).toEqual({ command: `cmd /d /s /c start "" '${executable}' '${page}'` });
      expect(browserLaunchOf(spec.id, 'win32', { appPath: '', executable: undefined, linuxBinary: '' })).toBeUndefined();
    }
  });
});
