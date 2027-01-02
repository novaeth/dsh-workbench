import { systemTimers } from '../../packages/shared/src/lib/timers.ts';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { Browser, detectBrowserPlatform, install, resolveBuildId } from '@puppeteer/browsers';
import { execa } from 'execa';
import { unzipSync } from 'fflate';

import { FIXTURE } from './fixture.mjs';
import { OPENCLI_PIN } from '../../packages/adapter-runtime/dist/index.js';
import { messageOf } from '../../packages/shared/src/contract/guards.ts';

const temp = process.env.RUNNER_TEMP ?? tmpdir();
const label = process.env.DESKTOP_SMOKE_OS ?? '';
const latestMode = process.env.DESKTOP_SMOKE_BROWSER_MODE === 'latest';
const logFile = label === '' ? undefined : `desktop-${label}-prep.log`;
if (logFile !== undefined) writeFileSync(logFile, '');
const log = (line) => {
  process.stdout.write(`${line}\n`);
  if (logFile !== undefined) appendFileSync(logFile, `${line}\n`);
};

const DOWNLOAD_ATTEMPTS = 3;
const DOWNLOAD_TIMEOUT_MS = 180_000;

async function download(url, file) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${url} -> ${response.status}`);
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
}

async function withRetries(what, run) {
  let last;
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt += 1) {
    try {
      await run();
      return;
    } catch (error) {
      last = error;
      if (attempt < DOWNLOAD_ATTEMPTS) {
        log(`${what}（第 ${String(attempt)} 次）失败：${messageOf(error)}，重试`);
        await new Promise((resolve) => {
          systemTimers.setTimeout(resolve, attempt * 3000);
        });
      }
    }
  }
  throw last;
}

function treeOf(dir, depth = 2) {
  if (!existsSync(dir)) return `（${dir} 不存在）`;
  const lines = [];
  const walk = (base, level) => {
    if (level > depth) return;
    for (const one of readdirSync(base, { withFileTypes: true }).slice(0, 20)) {
      lines.push(`${'  '.repeat(level - 1)}${one.name}${one.isDirectory() ? '/' : ''}`);
      if (one.isDirectory()) walk(join(base, one.name), level + 1);
    }
  };
  walk(dir, 1);
  return lines.join('\n');
}

function unzip(zip, dest) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  log(`${zip}: ${String(statSync(zip).size)} 字节`);
  const packed = unzipSync(readFileSync(zip), { filter: (file) => !file.name.endsWith('/') });
  for (const [name, data] of Object.entries(packed)) {
    const target = join(dest, name);
    const rel = relative(dest, target);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`扩展包里有越界路径：${name}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
  const entries = readdirSync(dest);
  if (entries.length === 0) throw new Error(`${zip} 解压后目录是空的：${dest}`);
}

function manifestDirOf(dir) {
  if (existsSync(join(dir, 'manifest.json'))) return dir;
  for (const one of readdirSync(dir, { withFileTypes: true })) {
    if (!one.isDirectory()) continue;
    const found = manifestDirOf(join(dir, one.name));
    if (found !== undefined) return found;
  }
  return undefined;
}

function writeEnv(entries) {
  const file = process.env.GITHUB_ENV;
  if (file === undefined || file === '') throw new Error('GITHUB_ENV 不在：这个脚本只在 CI 里跑');
  appendFileSync(file, `${entries.map(([key, value]) => `${key}=${value}`).join('\n')}\n`);
}

const browserPlatform = detectBrowserPlatform();
if (browserPlatform === undefined) throw new Error(`认不出平台：${process.platform}/${process.arch}`);
const buildId = latestMode
  ? await resolveBuildId(Browser.CHROME, browserPlatform, 'stable')
  : FIXTURE.chromeForTesting.version;
log(`cft: chrome@${buildId} · ${browserPlatform}${latestMode ? '（上游最新）' : '（fixture 钉住）'}`);
let chrome = '';
await withRetries('准备 Chrome', async () => {
  const installed = await install({
    browser: Browser.CHROME,
    buildId,
    cacheDir: join(temp, 'cft-cache'),
    platform: browserPlatform,
  });
  chrome = installed.executablePath;
});
if (!existsSync(chrome)) {
  throw new Error(`Chrome for Testing 没解出来：${chrome}\n解出来的目录：\n${treeOf(join(temp, 'cft-cache'))}`);
}
if (process.platform === 'win32') {
  const version = await execa('powershell', [
    '-NoProfile',
    '-Command',
    `(Get-Item '${chrome}').VersionInfo.FileVersion`,
  ]);
  log(`chrome: ${version.stdout.trim()}`);
} else {
  const version = await execa(chrome, ['--version']);
  log(`chrome: ${version.stdout.trim()}`);
}

const requestedPin = process.env.DSH_WB_OPENCLI_PIN?.trim() ?? '';
const pin = requestedPin === '' ? OPENCLI_PIN : requestedPin;
if (requestedPin === '' && process.env.GITHUB_ENV !== undefined) {
  appendFileSync(process.env.GITHUB_ENV, `DSH_WB_OPENCLI_PIN=${pin}\n`);
}
log(`opencli pin: ${pin}`);

let tag = FIXTURE.opencliExtension.tag;
let asset = FIXTURE.opencliExtension.asset;
if (latestMode) {
  const latest = await fetch('https://github.com/jackwener/opencli/releases/latest', { redirect: 'follow' });
  tag = latest.url.split('/').pop() ?? '';
  if (tag === '') throw new Error(`latest release 解析失败：${latest.url}`);
  const assets = await fetch(`https://github.com/jackwener/opencli/releases/expanded_assets/${tag}`).then((response) => response.text());
  asset = /opencli-extension-v[0-9.]+\.zip/u.exec(assets)?.[0] ?? '';
  if (asset === '') throw new Error(`latest release 里没有扩展包：${assets.slice(0, 200)}`);
}
log(`opencli 扩展：${tag} / ${asset}${latestMode ? '（上游最新）' : '（fixture 钉住，不跟上游）'}`);
const extensionUrl = `https://github.com/jackwener/opencli/releases/download/${tag}/${asset}`;
log(`extension: ${extensionUrl}`);
await withRetries('下载扩展', async () => {
  await download(extensionUrl, join(temp, 'opencli-ext.zip'));
  unzip(join(temp, 'opencli-ext.zip'), join(temp, 'opencli-ext'));
});
const extensionDir = manifestDirOf(join(temp, 'opencli-ext'));
if (extensionDir === undefined) throw new Error(`扩展包里没有 manifest.json：${join(temp, 'opencli-ext')}`);
const extension = JSON.parse(readFileSync(join(extensionDir, 'manifest.json'), 'utf8'));
log(`extension version: ${String(extension.version)} · dir: ${extensionDir}`);

const home = homedir();
const opencliBin =
  process.platform === 'win32'
    ? join(home, '.dsh', 'workbench', 'opencli', 'bin', 'opencli.cmd')
    : join(home, '.dsh', 'workbench', 'opencli', 'bin', 'opencli');
const nodeBin = join(
  process.env.LOCALAPPDATA ?? home,
  'Programs',
  'DeepSeek Harness',
  'resources',
  'runtime',
  'primary-runtime',
  'dependencies',
  'node',
  'bin',
);
const entries = [
  ['DESKTOP_SMOKE_CHROME', chrome],
  ['DESKTOP_SMOKE_EXTENSION', extensionDir],
  ['DESKTOP_SMOKE_OPENCLI', opencliBin],
  ...(process.platform === 'win32' && existsSync(nodeBin) ? [['DESKTOP_SMOKE_NODE_BIN', nodeBin]] : []),
];
writeEnv(entries);
log(`env: ${entries.map(([key, value]) => `${key}=${value}`).join(' · ')}`);
