import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromeFile } from './runtime.js';

function preparedChrome(): string | undefined {
  if (!existsSync(chromeFile)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(chromeFile, 'utf8')) as { executablePath?: unknown };
    return typeof parsed.executablePath === 'string' && parsed.executablePath !== '' ? parsed.executablePath : undefined;
  } catch {
    return undefined;
  }
}

function candidates(): string[] {
  if (process.platform === 'darwin') {
    return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  }
  if (process.platform === 'win32') {
    return [
      path.join(process.env.PROGRAMFILES ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
}

export function resolveChromeExecutable(): string | undefined {
  const explicit = process.env.WB_CHROME_EXECUTABLE?.trim();
  if (explicit !== undefined && explicit !== '') return explicit;
  const legacy = process.env.DESKTOP_SMOKE_CHROME?.trim();
  if (legacy !== undefined && legacy !== '') return legacy;
  const prepared = preparedChrome();
  if (prepared !== undefined && existsSync(prepared)) return prepared;
  return candidates().find((one) => one !== '' && existsSync(one));
}
