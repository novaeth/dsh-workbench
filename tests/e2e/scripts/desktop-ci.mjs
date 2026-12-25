import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const app = process.platform === 'win32'
  ? process.env.DESKTOP_EXE
  : process.env.WB_DESKTOP_APP ?? '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness';
const cdpProbe = path.join(root, 'scripts', 'desktop-smoke', 'cdp-probe.mjs');
const localePatch = path.join(root, 'tests', 'e2e', 'scripts', 'patch-desktop-locale.mjs');
const reports = path.join(root, 'tests', 'e2e', 'reports');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(reports, { recursive: true });
const appLog = path.join(reports, 'desktop-app.log');
const appErr = path.join(reports, 'desktop-app.err.log');

if (app === undefined || !existsSync(app)) throw new Error(`找不到 Desktop 可执行文件：${String(app)}`);

function disableUpdater() {
  const resources = process.platform === 'win32'
    ? path.join(path.dirname(app), 'resources')
    : path.join(path.dirname(app), '..', 'Resources');
  const config = path.join(resources, 'app-update.yml');
  if (existsSync(config)) renameSync(config, `${config}.e2e-disabled`);
}

function writeLocale() {
  const roots = process.platform === 'win32'
    ? [
      path.join(process.env.APPDATA ?? '', '@deepseek-ai', 'dsh-desktop'),
      path.join(process.env.APPDATA ?? '', 'dsh-desktop'),
    ]
    : [path.join(process.env.HOME ?? '', 'Library', 'Application Support', '@deepseek-ai', 'dsh-desktop')];
  for (const base of roots) {
    const dir = path.join(base, 'desktop');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'locale-cache'), 'zh-CN');
  }
}

function start(port) {
  const out = openSync(appLog, 'a');
  const err = openSync(appErr, 'a');
  const child = spawn(app, ['--remote-debugging-port', String(port), '--remote-allow-origins=*', '--lang=zh-CN', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], {
    cwd: process.platform === 'win32' ? path.dirname(app) : '/',
    env: {
      ...process.env,
      LANG: 'zh_CN.UTF-8',
      LC_ALL: 'zh_CN.UTF-8',
      DSH_DESKTOP_UPDATE_CHECK_INTERVAL_MS: '86400000',
      DSH_DESKTOP_UPDATE_CHECK_MAX_BACKOFF_MS: '86400000',
      DSH_DESKTOP_UPDATE_CHECK_JITTER: '0',
      DSH_DESKTOP_UPDATE_HTTP_IDLE_TIMEOUT_MS: '1500',
    },
    detached: true,
    stdio: ['ignore', out, err],
  });
  child.unref();
  closeSync(out);
  closeSync(err);
}

function isRunning() {
  if (process.platform === 'win32') {
    const result = spawnSync('tasklist', ['/FI', 'IMAGENAME eq DeepSeek Harness.exe'], { encoding: 'utf8' });
    return result.stdout.includes('DeepSeek Harness.exe');
  }
  return spawnSync('pgrep', ['-f', 'DeepSeek Harness'], { stdio: 'ignore' }).status === 0;
}

async function stop() {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/IM', 'DeepSeek Harness.exe', '/T', '/F'], { stdio: 'ignore' });
  } else {
    spawnSync('pkill', ['-f', 'DeepSeek Harness'], { stdio: 'ignore' });
  }
  for (let index = 0; index < 60; index += 1) {
    if (!isRunning()) break;
    await sleep(500);
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/IM', 'DeepSeek Harness.exe', '/T', '/F'], { stdio: 'ignore' });
  } else {
    spawnSync('pkill', ['-9', '-f', 'DeepSeek Harness'], { stdio: 'ignore' });
  }
}

async function waitPage(requested) {
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    const err = readFileSync(appErr, 'utf8');
    const matches = [...err.matchAll(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//gu)];
    const port = matches.length === 0 ? requested : Number(matches.at(-1)?.[1]);
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/json`);
      const text = await response.text();
      if (response.ok && text.includes('dsh-app://')) return port;
    } catch {
      await sleep(500);
      continue;
    }
    await sleep(500);
  }
  const out = readFileSync(appLog, 'utf8').slice(-4000);
  const err = readFileSync(appErr, 'utf8').slice(-4000);
  throw new Error(`Desktop 没有暴露 CDP 页面\n--- stdout ---\n${out}\n--- stderr ---\n${err}`);
}

async function waitWebOrigin() {
  const until = Date.now() + 180_000;
  while (Date.now() < until) {
    const match = [...readFileSync(appLog, 'utf8').matchAll(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/gu)].at(-1);
    if (match?.[1] !== undefined) return match;
    await sleep(1000);
  }
  return undefined;
}

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`命令失败（exit ${String(result.status)}）：${command} ${args.join(' ')}`);
}

async function installViaPluginPage(port, shot, spec, extra) {
  await stop();
  await sleep(2000);
  start(port);
  const actual = await waitPage(port);
  run(process.execPath, [cdpProbe, String(actual), shot, '--install-via-ui'], {
    ...process.env,
    DESKTOP_WORKBENCH_SPEC: spec,
    ...(extra === undefined ? {} : { DESKTOP_SMOKE_EXTRA_PLUGIN: extra }),
  });
}

async function main() {
  disableUpdater();
  writeLocale();
  await stop();
  await sleep(1500);
  await installViaPluginPage(9222, 'desktop-ci-workbench.png', path.join(root, 'packages', 'core'), path.join(root, 'packages', 'dev-plugin'));
  await stop();
  await sleep(3000);
  run(process.execPath, [localePatch]);
  writeFileSync(appLog, '');
  writeFileSync(appErr, '');
  start(9223);
  const latestPort = await waitPage(9223);
  const version = await fetch(`http://127.0.0.1:${String(latestPort)}/json/version`).then((response) => response.json()).catch(() => ({}));
  const cdpWs = typeof version.webSocketDebuggerUrl === 'string' ? version.webSocketDebuggerUrl : '';
  const web = await waitWebOrigin();

  const smoke = process.env.WB_E2E_SMOKE === '1';
  const pnpm = process.platform === 'win32' ? process.env.ComSpec ?? 'cmd.exe' : 'pnpm';
  const projects = ['--project=scenes', '--project=flows'];
  const pnpmArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', smoke ? 'pnpm e2e:scenes --grep audit-working-forever' : 'pnpm e2e --project=scenes --project=flows']
    : smoke ? ['e2e:scenes', '--grep', 'audit-working-forever'] : ['e2e', ...projects];
  console.log('[e2e] app stderr 尾部');
  console.log(readFileSync(appErr, 'utf8').slice(-4000));
  run(pnpm, pnpmArgs, {
    ...process.env,
    WB_E2E_TARGET: 'desktop',
    WB_CDP_URL: `http://127.0.0.1:${String(latestPort)}`,
    ...(cdpWs === '' ? {} : { WB_CDP_WS: cdpWs }),
    ...(web?.[1] === undefined ? {} : { WB_BASE_URL: web[1] }),
  });
}

try {
  await main();
} finally {
  await stop();
}
