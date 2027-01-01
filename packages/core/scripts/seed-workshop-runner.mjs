import { realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import which from 'which';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { splitShellLine } from '@dsh-workbench/shared/host-internal/platform';
import { pnpmOverrideOf } from '@dsh-workbench/shared/host-internal/profile';
import { appendTextFile, ensureDir } from '@dsh-workbench/shared/host-internal/runtime';
import { createNodeProcessHost } from '@dsh-workbench/shared/host-internal/seam';
import { seedWorkshop, workshopPathsOf } from '@dsh-workbench/shared/host-internal/workspace';

const RUNNER_PATH = fileURLToPath(import.meta.url);
const OWN_PACKAGE_ROOT = dirname(dirname(RUNNER_PATH));

export function workshopPackageRootOfScript(script) {
  if (typeof script !== 'string') return undefined;
  const trimmed = script.trim();
  if (trimmed === '') return undefined;
  const file = resolve(trimmed);
  if (basename(file) !== 'seed-workshop.sh' || basename(dirname(file)) !== 'scripts') return undefined;
  return dirname(dirname(file));
}

export async function runWorkshopSeedCli(options = {}) {
  const parsedMode = seedModeOf(options.mode ?? process.argv[2]);
  if (!parsedMode.ok) {
    process.stderr.write(`seed-workshop: ${parsedMode.reason}\n`);
    process.exitCode = 1;
    return undefined;
  }
  const mode = parsedMode.value;
  const packageRoot = resolve(options.packageRoot ?? process.argv[3] ?? OWN_PACKAGE_ROOT);
  const env = process.env;
  const logFile = workshopPathsOf(env).seedLog;
  const log = (line) => writeLog(logFile, `${line}\n`);
  const waitMs = waitMsOf(env);
  let result;
  try {
    result = await seedWorkshop({
      mode,
      packageRoot,
      env,
      install: (context) => installWorkshop(context),
      detachSync: (context) => detachWorkshop(context, packageRoot, logFile),
      log,
      ...(waitMs === undefined ? {} : { waitMs }),
    });
  } catch (error) {
    writeLog(logFile, `→ ⚠️ 工坊自愈出错：${messageOf(error)}\n`);
    process.exitCode = 1;
    return undefined;
  }
  process.exitCode = result.exitCode;
  return result;
}

function seedModeOf(raw) {
  if (raw === undefined || raw === 'full' || raw === 'skeleton') return { ok: true, value: 'full' };
  if (raw === 'entry' || raw === 'sync') return { ok: true, value: raw };
  return { ok: false, reason: `未知模式 '${String(raw)}'（可用：entry、sync、full、skeleton）` };
}

function appendOutcomeOf(logFile, text) {
  try {
    appendTextFile(logFile, text);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}

function writeLog(logFile, text) {
  if (!appendOutcomeOf(logFile, text).ok) return;
  if (process.stdout.isTTY === true) process.stdout.write(text);
}

function waitMsOf(env) {
  const ms = numericOf(env['DSH_WB_SYNC_WAIT_MS']);
  if (ms !== undefined) return ms;
  const seconds = numericOf(env['SYNC_LOCK_WAIT_SECONDS']);
  return seconds === undefined ? undefined : seconds * 1000;
}

function numericOf(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}


function realPathOutcomeOf(path) {
  try {
    return { ok: true, value: realpathSync(path) };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}

function envValueOf(env, name) {
  const wanted = name.toLowerCase();
  const key = Object.keys(env).find((one) => one.toLowerCase() === wanted);
  return key === undefined ? undefined : env[key];
}

function pnpmOnPathOf(env) {
  const path = envValueOf(env, 'PATH') ?? '';
  const pathExt = envValueOf(env, 'PATHEXT');
  return which.sync('pnpm', {
    path,
    ...(pathExt === undefined ? {} : { pathExt }),
    nothrow: true,
  });
}

function pnpmInvocationOf(context, mergedEnv) {
  const configured = pnpmOverrideOf({ DSH_WB_PNPM: context.env['DSH_WB_PNPM'] ?? mergedEnv['DSH_WB_PNPM'] });
  if (configured !== undefined) {
    const parts = splitShellLine(configured);
    if (parts.length > 0) {
      return { file: parts[0], args: [...parts.slice(1), 'install', '--no-frozen-lockfile'] };
    }
  }
  const found = pnpmOnPathOf(mergedEnv);
  if (found === null) {
    throw new Error(
      `找不到 pnpm：宿主没有铺好，PATH 上也没有；安装完成 pnpm 后重新运行：cd ${context.diy} && pnpm install`,
    );
  }
  return { file: found, args: ['install', '--no-frozen-lockfile'] };
}

function spawnOutcomeOf(host, options) {
  try {
    return { ok: true, value: host.spawn(options) };
  } catch (error) {
    return { ok: false, reason: messageOf(error) };
  }
}

function appendInstallOutput(logFile, output) {
  if (output === '') return;
  if (!appendOutcomeOf(logFile, output.endsWith('\n') ? output : `${output}\n`).ok) return;
  if (process.stdout.isTTY === true) process.stdout.write(output);
}

async function installWorkshop(context) {
  const mergedEnv = { ...process.env, ...context.env };
  const command = pnpmInvocationOf(context, mergedEnv);
  const spawned = spawnOutcomeOf(createNodeProcessHost(), {
    file: command.file,
    args: command.args,
    env: mergedEnv,
    cwd: context.diy,
    detached: false,
    stdio: 'pipe',
    windowsHide: true,
  });
  if (!spawned.ok) {
    appendInstallOutput(context.logFile, `${spawned.reason}\n`);
    return 1;
  }
  const child = spawned.value;
  let output = '';
  const code = await new Promise((resolvePromise) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolvePromise(value);
    };
    child.stdout?.onData((chunk) => { output += chunk; });
    child.stderr?.onData((chunk) => { output += chunk; });
    child.onError((error) => {
      output += `${messageOf(error)}\n`;
      finish(1);
    });
    child.onExit(({ code: exitCode }) => {
      setTimeout(() => finish(exitCode ?? 1), 0);
    });
  });
  appendInstallOutput(context.logFile, output);
  return code;
}

function detachWorkshop(context, packageRoot, logFile) {
  const env = { ...process.env, ...context.env };
  try {
    ensureDir(dirname(logFile));
    const spawned = spawnOutcomeOf(createNodeProcessHost(), {
      file: process.execPath,
      args: [RUNNER_PATH, 'sync', packageRoot],
      env,
      detached: true,
      stdio: 'log',
      logFile,
      windowsHide: true,
    });
    if (!spawned.ok) {
      writeLog(logFile, `→ 后台自愈没起来：${spawned.reason}\n`);
      return;
    }
    spawned.value.onError((error) => writeLog(logFile, `→ 后台自愈没起来：${messageOf(error)}\n`));
    spawned.value.unref();
  } catch (error) {
    writeLog(logFile, `→ 后台自愈没起来：${messageOf(error)}\n`);
  }
}

function isMain() {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  const entryReal = realPathOutcomeOf(entry);
  const runnerReal = realPathOutcomeOf(RUNNER_PATH);
  if (entryReal.ok && runnerReal.ok) return entryReal.value === runnerReal.value;
  return resolve(entry) === resolve(RUNNER_PATH);
}

if (isMain()) await runWorkshopSeedCli({ mode: process.argv[2], packageRoot: process.argv[3] });
