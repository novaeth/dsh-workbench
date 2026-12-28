import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import {
  coreRoot,
  devPluginRoot,
  dshHome,
  ensureRuntimeDir,
  profileDir,
  profileName,
  REPORTS_DIR,
  ROOT,
  workbenchLog,
} from './runtime.js';

interface DshInvocation {
  readonly file: string;
  readonly prefix: readonly string[];
}

interface StartedWorkbench {
  readonly baseUrl: string;
  readonly loginUrl: string;
  readonly pid: number;
  readonly logFile: string;
}

export interface StartWorkbenchOptions {
  readonly home?: string;
  readonly profile?: string;
  readonly extraPlugins?: readonly string[];
  readonly reuse?: boolean;
  readonly devPlugin?: boolean;
  readonly opencli?: boolean;
}

function resolveDshEntry(): string {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (dir === '') continue;
    const pkg = path.join(path.dirname(dir), '@deepseek-ai', 'dsh', 'package.json');
    if (!existsSync(pkg)) continue;
    const parsed = JSON.parse(readFileSync(pkg, 'utf8')) as { bin?: unknown };
    const field = parsed.bin;
    const relative = typeof field === 'string'
      ? field
      : typeof field === 'object' && field !== null && typeof (field as Record<string, unknown>).dsh === 'string'
        ? String((field as Record<string, unknown>).dsh)
        : '';
    if (relative === '') continue;
    const entry = path.resolve(path.dirname(pkg), relative);
    if (existsSync(entry)) return entry;
  }
  return '';
}

function shimFreeDsh(bin: string): DshInvocation | undefined {
  if (!bin.toLowerCase().endsWith('.js') && !bin.toLowerCase().endsWith('.mjs')) return undefined;
  return { file: process.execPath, prefix: [bin] };
}

function dshInvocation(): DshInvocation {
  const bin = process.env.WB_DSH_BIN?.trim() || 'dsh';
  const direct = shimFreeDsh(bin);
  if (direct !== undefined) return direct;
  if (process.platform !== 'win32' || bin.toLowerCase().endsWith('.exe')) return { file: bin, prefix: [] };
  const entry = resolveDshEntry();
  if (entry !== '') return { file: process.execPath, prefix: [entry] };
  return { file: process.env.ComSpec ?? 'cmd.exe', prefix: ['/d', '/c', bin] };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function cleanEnv(extra: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  for (const key of ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_WEB_URL', 'DSH_SESSION_ID', 'DSH_SHELL']) {
    delete env[key];
  }
  return env;
}

interface CommandInvocation {
  readonly file: string;
  readonly args: readonly string[];
}

function invocationOf(bin: string, args: readonly string[]): CommandInvocation {
  const resolved = bin === 'dsh' ? dshInvocation() : undefined;
  if (resolved !== undefined) return { file: resolved.file, args: [...resolved.prefix, ...args] };
  const direct = shimFreeDsh(bin);
  if (direct !== undefined) return { file: direct.file, args: [...direct.prefix, ...args] };
  if (process.platform === 'win32' && !bin.toLowerCase().endsWith('.exe')) {
    return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/c', bin, ...args] };
  }
  return { file: bin, args };
}

function runProcess(command: CommandInvocation, env: NodeJS.ProcessEnv, timeoutMs: number, label: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child: ChildProcess = spawn(command.file, [...command.args], {
      cwd: ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${label} 超时（${String(timeoutMs)}ms）：${output.slice(-2000)}`));
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(output);
        return;
      }
      reject(new Error(`${label} 失败（exit ${String(code)}）：${output.slice(-4000)}`));
    });
  });
}

function runDsh(args: readonly string[], env: NodeJS.ProcessEnv, timeoutMs: number, label: string): Promise<string> {
  const bin = process.env.WB_DSH_BIN?.trim() || 'dsh';
  return runProcess(invocationOf(bin, args), env, timeoutMs, label);
}

function opencliPin(): string {
  const text = readFileSync(path.join(ROOT, 'packages', 'adapter-runtime', 'src', 'foundation', 'opencli-identity.ts'), 'utf8');
  const match = /OPENCLI_PIN\s*=\s*["']([^"']+)["']/u.exec(text);
  if (match?.[1] === undefined) throw new Error('读不到 OPENCLI_PIN');
  return match[1];
}

async function prepareOpencli(env: NodeJS.ProcessEnv, home: string): Promise<void> {
  const base = path.join(home, 'workbench', 'opencli');
  const toolchain = path.join(base, 'toolchain');
  const marker = path.join(toolchain, 'node_modules', '@jackwener', 'opencli', 'package.json');
  if (existsSync(marker)) return;
  mkdirSync(toolchain, { recursive: true });
  mkdirSync(REPORTS_DIR, { recursive: true });
  const output = await runProcess(
    invocationOf(process.platform === 'win32' ? 'npm.cmd' : 'npm', [
      'install',
      '--prefix',
      toolchain,
      '--no-audit',
      '--no-fund',
      '--save-exact',
      `@jackwener/opencli@${opencliPin()}`,
    ]),
    env,
    240_000,
    '安装 opencli 隔离运行时',
  );
  writeFileSync(path.join(REPORTS_DIR, 'opencli-install.log'), output);
}

function requireBuilds(withDevPlugin: boolean): void {
  const required = [
    path.join(coreRoot, 'dist', 'host', 'index.js'),
    path.join(coreRoot, 'client.js'),
    ...(withDevPlugin ? [path.join(devPluginRoot, 'dist', 'host', 'index.js')] : []),
  ];
  const missing = required.filter((one) => !existsSync(one));
  if (missing.length > 0) {
    const extra = withDevPlugin ? ' 和 pnpm --filter @dsh-workbench/dev-plugin run build' : '';
    throw new Error(`E2E 需要先构建产物，缺：${missing.join('、')}。先跑 pnpm run build:libs${extra}`);
  }
}

function patchProfile(dir: string): void {
  const manifestPath = path.join(dir, 'package.json');
  if (!existsSync(manifestPath)) throw new Error(`profile 清单不存在：${manifestPath}`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    dependencies?: Record<string, string>;
    dsh?: { profile?: { bundles?: string[] } };
  };
  const bundles = new Set(manifest.dsh?.profile?.bundles ?? []);
  bundles.add('@dsh-workbench/dev-plugin');
  const dependencies = { ...(manifest.dependencies ?? {}), '@dsh-workbench/dev-plugin': `link:${devPluginRoot}` };
  const next = {
    ...manifest,
    dependencies,
    dsh: {
      ...manifest.dsh,
      profile: {
        ...manifest.dsh?.profile,
        bundles: [...bundles],
      },
    },
  };
  writeFileSync(manifestPath, `${JSON.stringify(next, null, 2)}\n`);
  const link = path.join(dir, 'node_modules', '@dsh-workbench', 'dev-plugin');
  mkdirSync(path.dirname(link), { recursive: true });
  rmSync(link, { recursive: true, force: true });
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  symlinkSync(devPluginRoot, link, type);
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close((error) => {
        if (error !== undefined) reject(error);
        else resolve(port);
      });
    });
  });
}

async function waitForLoginUrl(logFile: string, timeoutMs: number): Promise<{ loginUrl: string; baseUrl: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const text = readFileSync(logFile, 'utf8');
      const match = /dsh web:\s*(http\S+)/u.exec(text);
      if (match?.[1] !== undefined) {
        const loginUrl = match[1];
        return { loginUrl, baseUrl: new URL(loginUrl).origin };
      }
    } catch {
      await sleep(250);
      continue;
    }
    await sleep(250);
  }
  let tail: string;
  try {
    tail = readFileSync(logFile, 'utf8').slice(-4000);
  } catch {
    tail = '（没有日志）';
  }
  throw new Error(`等工作台登录 URL 超时（${String(timeoutMs)}ms）：${tail}`);
}

export async function startWorkbench(options: StartWorkbenchOptions = {}): Promise<StartedWorkbench> {
  const custom = options.home !== undefined || options.profile !== undefined;
  const home = options.home ?? dshHome;
  const profile = options.profile ?? profileName;
  const dir = custom ? path.join(home, 'profiles', profile) : profileDir;
  const logFile = custom ? path.join(REPORTS_DIR, `workbench-${profile}.log`) : workbenchLog;
  const withDevPlugin = options.devPlugin ?? true;
  requireBuilds(withDevPlugin);
  ensureRuntimeDir();
  const reuse = options.reuse ?? process.env.WB_E2E_REUSE_HOME === '1';
  if (!reuse) {
    rmSync(home, { recursive: true, force: true });
  }
  mkdirSync(dir, { recursive: true });
  const env = cleanEnv({ DSH_HOME: home });
  if (!reuse || !existsSync(path.join(dir, 'package.json'))) {
    await runDsh([profile, '--from-default-profile', 'web', '--dump-config'], env, 180_000, '创建 E2E profile');
    await runDsh(['plugin', '--profile', profile, 'add', `link:${coreRoot}`], env, 240_000, '安装工作台到 E2E profile');
    for (const spec of options.extraPlugins ?? []) {
      await runDsh(['plugin', '--profile', profile, 'add', spec], env, 240_000, `安装插件 ${spec}`);
    }
  }
  if (withDevPlugin) patchProfile(dir);
  if (options.opencli ?? process.env.WB_E2E_SKIP_OPENCLI !== '1') await prepareOpencli(env, home);
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const port = await freePort();
    writeFileSync(logFile, '');
    const { file, prefix } = dshInvocation();
    const child = spawn(file, [...prefix, profile, '--port', String(port), '--no-open'], {
      cwd: ROOT,
      env: cleanEnv({
        DSH_HOME: home,
        DSH_WORKBENCH_HOME: path.join(home, 'workbench'),
        DSH_WORKBENCH_ROOT: coreRoot,
        DSH_WB_SHELL_ROOT: coreRoot,
        WORKBENCH_PROFILE: profile,
        WB_FIXTURE_TIME_SCALE: process.env.WB_FIXTURE_TIME_SCALE ?? '0.2',
      }),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const sink = createWriteStream(logFile, { flags: 'a' });
    child.stdout?.pipe(sink);
    child.stderr?.pipe(sink);
    child.on('exit', (code) => {
      appendFileSync(logFile, `\n[e2e] 工作台退出 code=${String(code)}\n`);
    });
    child.on('error', (error) => {
      appendFileSync(logFile, `\n[e2e] 工作台启动失败 ${String(error)}\n`);
    });
    child.unref();
    if (child.pid === undefined) throw new Error('工作台没有 pid');
    try {
      const { loginUrl, baseUrl } = await waitForLoginUrl(logFile, 120_000);
      return { baseUrl, loginUrl, pid: child.pid, logFile };
    } catch (error) {
      lastError = error;
      await stopWorkbench(child.pid);
    }
  }
  throw lastError;
}

export async function stopWorkbench(pid: number): Promise<void> {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      return;
    }
  }
  for (let index = 0; index < 50; index += 1) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await sleep(100);
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      return;
    }
  }
}
