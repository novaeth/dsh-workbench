import dayjs from 'dayjs';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { binDir, dshHomeOf, seedLog, workbenchRootOf, workshopDir } from '../data/data-root.js';
import type { RootEnv } from '../data/data-root.js';
import { writeTextFile } from '../runtime/fs/fs-write.js';
import { epochOf, now as timeNow } from '../runtime/time.js';
import { acquireLock, LOCK_WAIT_MS, releaseLock, startHeartbeat } from './workshop-lock.js';
import { writeWorkshopSkeleton } from './workshop-skeleton.js';
import { messageOf, recordOf } from '../../contract/guards.js';
import { outcomeOf, readJson } from './workshop-util.js';

export type WorkshopSeedMode = 'entry' | 'full' | 'sync';

export type WorkshopSeedAction = 'noop' | 'skeleton' | 'detached' | 'synced' | 'failed';

export interface WorkshopPaths {
  readonly dshHome: string;
  readonly workbenchHome: string;
  readonly diy: string;
  readonly manifest: string;
  readonly syncState: string;
  readonly syncLock: string;
  readonly seedLog: string;
  readonly entryDir: string;
  readonly entryFile: string;
  readonly packages: string;
}

export interface WorkshopInstallContext {
  readonly diy: string;
  readonly logFile: string;
  readonly env: Readonly<Record<string, string>>;
}

export interface WorkshopDetachContext {
  readonly shellRoot: string;
  readonly version: string;
  readonly env: Readonly<Record<string, string>>;
  readonly logFile: string;
}

export type WorkshopSeedEnv = RootEnv & { readonly DSH_WB_SHELL_ROOT?: string | undefined };

export interface SeedWorkshopInput {
  readonly mode: WorkshopSeedMode;
  readonly packageRoot: string;
  readonly shellRoot?: string | undefined;
  readonly env?: WorkshopSeedEnv | undefined;
  readonly install: (context: WorkshopInstallContext) => Promise<number> | number;
  readonly detachSync: (context: WorkshopDetachContext) => void;
  readonly log?: ((line: string) => void) | undefined;
  readonly now?: (() => number) | undefined;
  readonly sleep?: ((ms: number) => void | Promise<void>) | undefined;
  readonly waitMs?: number | undefined;
}

export interface WorkshopSeedResult {
  readonly exitCode: number;
  readonly action: WorkshopSeedAction;
  readonly version?: string | undefined;
}

export interface WorkshopSeedPlanInput {
  readonly packageRoot: string;
  readonly env?: WorkshopSeedEnv | undefined;
}

export type WorkshopSeedPlanMode = 'entry' | 'full';

export interface WorkshopSeedPlan {
  readonly paths: WorkshopPaths;
  readonly env: Readonly<Record<string, string>>;
  readonly log: string;
  readonly modes: readonly WorkshopSeedPlanMode[];
}

interface WorkshopSpecs {
  readonly core: string;
  readonly moduleTools: string;
  readonly shared: string;
}

interface WorkshopTarget {
  readonly shellVersion: string;
  readonly skeletonVersion: string;
  readonly specs: WorkshopSpecs;
  readonly primitives: string;
  readonly pnpmPin: string;
  readonly repoRoot: string | undefined;
}

interface WorkshopInstalled {
  readonly core: string;
  readonly moduleTools: string;
  readonly shared: string;
}

interface WorkshopRuntime {
  readonly paths: WorkshopPaths;
  readonly env: RootEnv;
  readonly shellRoot: string;
  readonly log: (line: string) => void;
  readonly now: () => number;
  readonly sleep: (ms: number) => void | Promise<void>;
  readonly waitMs: number;
  readonly install: (context: WorkshopInstallContext) => Promise<number> | number;
  readonly detachSync: (context: WorkshopDetachContext) => void;
}

const PNPM_FALLBACK = 'pnpm@10.32.1';
const BACKOFF_MS = 3600 * 1000;

export function workshopPathsOf(env: RootEnv = process.env): WorkshopPaths {
  const dshHome = dshHomeOf(undefined, env);
  const workbenchHome = workbenchRootOf(undefined, env);
  const diy = workshopDir(workbenchHome);
  const entryDir = binDir(workbenchHome);
  return {
    dshHome,
    workbenchHome,
    diy,
    manifest: join(diy, 'package.json'),
    syncState: join(diy, '.sync.json'),
    syncLock: join(diy, '.sync.lock'),
    seedLog: seedLog(workbenchHome),
    entryDir,
    entryFile: join(entryDir, 'dsh-wb-module'),
    packages: join(diy, 'packages'),
  };
}

export function workshopSeedPlanOf(input: WorkshopSeedPlanInput): WorkshopSeedPlan {
  const env = input.env ?? process.env;
  const paths = workshopPathsOf(env);
  const installedCopy = input.packageRoot.split(/[\\/]/).includes('node_modules');
  const ready = existsSync(paths.manifest) && existsSync(join(paths.diy, 'node_modules'));
  const modes: WorkshopSeedPlanMode[] = installedCopy && !ready ? ['entry', 'full'] : ['entry'];
  return {
    paths,
    env: {
      DSH_HOME: paths.dshHome,
      DSH_WORKBENCH_HOME: paths.workbenchHome,
      DSH_WB_SHELL_ROOT: input.packageRoot,
    },
    log: paths.seedLog,
    modes,
  };
}

export async function seedWorkshop(input: SeedWorkshopInput): Promise<WorkshopSeedResult> {
  const env: WorkshopSeedEnv = input.env ?? process.env;
  const paths = workshopPathsOf(env);
  const shellRoot = resolveShellRoot(input);
  const runtime: WorkshopRuntime = {
    paths,
    env,
    shellRoot,
    log: input.log ?? (() => {}),
    now: input.now ?? (() => timeNow()),
    sleep: input.sleep ?? defaultSleep,
    waitMs: input.waitMs ?? LOCK_WAIT_MS,
    install: input.install,
    detachSync: input.detachSync,
  };
  if (input.mode === 'entry') return runEntry(runtime, input.packageRoot);
  if (input.mode === 'sync') {
    const result = await runSync(runtime, input.packageRoot);
    return { exitCode: result.exitCode, action: result.action, version: result.version };
  }
  return runFull(runtime, input.packageRoot);
}

function resolveShellRoot(input: SeedWorkshopInput): string {
  if (input.shellRoot !== undefined) return input.shellRoot;
  const configured = input.env?.['DSH_WB_SHELL_ROOT'];
  if (typeof configured === 'string') return configured;
  return process.env['DSH_WB_SHELL_ROOT'] ?? '';
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => {
    if (ms <= 0) resolveSleep();
    else setTimeout(resolveSleep, ms);
  });
}

function noop(version?: string): WorkshopSeedResult {
  return version === undefined ? { exitCode: 0, action: 'noop' } : { exitCode: 0, action: 'noop', version };
}

function versionOf(file: string): string {
  const manifest = recordOf(readJson(file));
  const version = manifest?.['version'];
  return typeof version === 'string' ? version : '';
}

function physicalPath(path: string): string {
  const real = outcomeOf(() => realpathSync(path));
  return real.ok ? real.value : resolve(path);
}

function repoRootOf(packageRoot: string): string | undefined {
  const physicalRoot = physicalPath(packageRoot);
  let current = physicalRoot;
  for (;;) {
    const core = join(current, 'packages', 'core');
    const tooling = existsSync(join(current, 'packages', 'module-tools', 'package.json'));
    const shared = existsSync(join(current, 'packages', 'shared', 'package.json'));
    if (tooling && shared && physicalPath(core) === physicalRoot && existsSync(join(core, 'package.json'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function primitivesOf(shellRoot: string, packageRoot: string): string {
  const root = shellRoot !== '' && existsSync(join(shellRoot, 'package.json')) ? shellRoot : packageRoot;
  const manifest = recordOf(readJson(join(root, 'package.json')));
  const dev = recordOf(manifest?.['devDependencies']);
  const pinned = dev?.['@deepseek-ai/dsh-client-ui-primitives'];
  return typeof pinned === 'string' ? pinned : '';
}

function pnpmPinOf(repoRoot: string | undefined): string {
  if (repoRoot === undefined) return PNPM_FALLBACK;
  const manifest = recordOf(readJson(join(repoRoot, 'package.json')));
  const pin = manifest?.['packageManager'];
  return typeof pin === 'string' && pin !== '' ? pin : PNPM_FALLBACK;
}

function specsOf(repoRoot: string | undefined, version: string): WorkshopSpecs {
  if (repoRoot !== undefined) {
    return {
      core: `link:${resolve(join(repoRoot, 'packages', 'core'))}`,
      moduleTools: `link:${resolve(join(repoRoot, 'packages', 'module-tools'))}`,
      shared: `link:${resolve(join(repoRoot, 'packages', 'shared'))}`,
    };
  }
  const target = version === '' ? '0' : version;
  return { core: `^${target}`, moduleTools: `^${target}`, shared: `^${target}` };
}

function targetOf(shellRoot: string, packageRoot: string): WorkshopTarget {
  const shellVersion = shellRoot === '' ? '' : versionOf(join(shellRoot, 'package.json'));
  const copyVersion = versionOf(join(packageRoot, 'package.json'));
  const repoRoot = repoRootOf(packageRoot);
  const skeletonVersion = shellVersion !== '' ? shellVersion : copyVersion;
  return {
    shellVersion,
    skeletonVersion,
    specs: specsOf(repoRoot, shellVersion !== '' ? shellVersion : skeletonVersion),
    primitives: primitivesOf(shellRoot, packageRoot),
    pnpmPin: pnpmPinOf(repoRoot),
    repoRoot,
  };
}

function installedOf(paths: WorkshopPaths): WorkshopInstalled {
  const root = join(paths.diy, 'node_modules', '@dsh-workbench');
  return {
    core: versionOf(join(root, 'core', 'package.json')),
    moduleTools: versionOf(join(root, 'module-tools', 'package.json')),
    shared: versionOf(join(root, 'shared', 'package.json')),
  };
}

function alignedOf(installed: WorkshopInstalled, version: string): boolean {
  return installed.core === version && installed.moduleTools === version && installed.shared === version;
}

function envOf(runtime: WorkshopRuntime): Readonly<Record<string, string>> {
  const values: Record<string, string> = {
    DSH_HOME: runtime.paths.dshHome,
    DSH_WORKBENCH_HOME: runtime.paths.workbenchHome,
  };
  if (runtime.shellRoot !== '') values['DSH_WB_SHELL_ROOT'] = runtime.shellRoot;
  return values;
}

function backoffActive(stateFile: string, version: string, now: number): boolean {
  const state = recordOf(readJson(stateFile));
  if (state?.['state'] !== 'failed' || state['version'] !== version) return false;
  const at = state['at'];
  if (typeof at !== 'string') return false;
  const parsed = epochOf(at);
  return Number.isFinite(parsed) && now - parsed < BACKOFF_MS;
}

function writeState(runtime: WorkshopRuntime, state: string, version: string, reason: string): void {
  const body: Record<string, string> = {
    state,
    version,
    at: dayjs(runtime.now()).toISOString(),
  };
  if (reason !== '') body['reason'] = reason;
  const written = outcomeOf(() => writeTextFile(runtime.paths.syncState, `${JSON.stringify(body, null, 2)}\n`));
  if (!written.ok) {
    runtime.log(`→ ⚠️ 自愈状态没写成（${runtime.paths.syncState}）：${written.reason} —— 安装结论仍按实装版本复核`);
  }
}

function maybeStartSynced(runtime: WorkshopRuntime, packageRoot: string): boolean {
  const target = targetOf(runtime.shellRoot, packageRoot);
  if (runtime.shellRoot === '' || target.shellVersion === '') return false;
  if (!existsSync(runtime.paths.manifest)) return false;
  const installed = installedOf(runtime.paths);
  if (installed.core === '' || installed.moduleTools === '' || installed.shared === '') return false;
  if (alignedOf(installed, target.shellVersion)) return false;
  if (backoffActive(runtime.paths.syncState, target.shellVersion, runtime.now())) return false;
  runtime.log(
    `→ 工坊与基准不同代（实装 core=${installed.core} tools=${installed.moduleTools} shared=${installed.shared}；基准 ${runtime.shellRoot} = ${target.shellVersion}）—— 后台自愈`,
  );
  runtime.detachSync({
    shellRoot: runtime.shellRoot,
    version: target.shellVersion,
    env: envOf(runtime),
    logFile: runtime.paths.seedLog,
  });
  return true;
}

function runEntry(runtime: WorkshopRuntime, packageRoot: string): WorkshopSeedResult {
  const detached = maybeStartSynced(runtime, packageRoot);
  if (!detached) return noop();
  const target = targetOf(runtime.shellRoot, packageRoot);
  return { exitCode: 0, action: 'detached', version: target.shellVersion };
}

async function runFull(runtime: WorkshopRuntime, packageRoot: string): Promise<WorkshopSeedResult> {
  const target = targetOf(runtime.shellRoot, packageRoot);
  mkdirSync(runtime.paths.packages, { recursive: true });
  if (existsSync(runtime.paths.manifest)) {
    runtime.log(`→ DIY 工坊已存在，跳过建骨架（要重来就先删掉 ${runtime.paths.diy}）`);
  } else {
    runtime.log(`→ 建 DIY 工坊 ${runtime.paths.diy}`);
    writeWorkshopSkeleton(runtime.paths, target);
  }
  if (target.repoRoot !== undefined && existsSync(runtime.paths.manifest)) {
    rewriteManifest(runtime.paths.manifest, target.specs, undefined);
  }
  if (existsSync(join(runtime.paths.diy, 'node_modules'))) {
    runtime.log('→ 工坊依赖已装，跳过');
    if (maybeStartSynced(runtime, packageRoot)) {
      return { exitCode: 0, action: 'detached', version: target.shellVersion };
    }
    return { exitCode: 0, action: 'skeleton' };
  }
  if (target.shellVersion !== '') {
    return runSync(runtime, packageRoot);
  }
  runtime.log('→ 装工坊依赖（第一次会下载 react / typescript / vitest，几百 MB，之后不再下）');
  try {
    const code = await runtime.install({ diy: runtime.paths.diy, logFile: runtime.paths.seedLog, env: envOf(runtime) });
    if (code !== 0) {
      runtime.log('→ ⚠️ 装工坊依赖失败。若上面报 EPERM：link 目标在可写根之外 —— 到宿主终端重新运行 setup（它由人运行、不受会话沙箱）。');
      runtime.log('   安装完成前工坊里的模块不能运行 pnpm build / check；恢复后在工坊根重新运行 pnpm install 即可。');
      return { exitCode: 1, action: 'failed' };
    }
  } catch (error) {
    runtime.log(`→ ⚠️ 装工坊依赖失败：${messageOf(error)}`);
    return { exitCode: 1, action: 'failed' };
  }
  return { exitCode: 0, action: 'skeleton' };
}

async function runSync(runtime: WorkshopRuntime, packageRoot: string): Promise<WorkshopSeedResult> {
  if (runtime.shellRoot === '' || !existsSync(join(runtime.shellRoot, 'package.json'))) return noop();
  if (!existsSync(runtime.paths.manifest)) return noop();
  const target = targetOf(runtime.shellRoot, packageRoot);
  if (target.shellVersion === '') {
    runtime.log(`→ ⚠️ 基准 ${runtime.shellRoot} 里读不到版本，本次自愈没有运行`);
    return { exitCode: 1, action: 'failed' };
  }
  const shellVersion = target.shellVersion;
  if (target.repoRoot !== undefined && alignedOf(installedOf(runtime.paths), shellVersion)) {
    writeState(runtime, 'ok', shellVersion, '');
    runtime.log(`→ 工坊是仓库副本（link:），天然同代，写 ok（${shellVersion}）`);
    return { exitCode: 0, action: 'synced', version: shellVersion };
  }
  if (backoffActive(runtime.paths.syncState, shellVersion, runtime.now())) {
    runtime.log(`→ 同代的上一次自愈失败过，还在一小时退避窗口内 —— 本次跳过（原因在 ${runtime.paths.syncState}）`);
    return noop(shellVersion);
  }
  const lock = await acquireLock(runtime, shellVersion);
  if (lock.kind === 'unwritable') {
    const reason = `建不出自愈锁（${runtime.paths.syncLock}）—— ${runtime.paths.diy} 不可写？`;
    runtime.log(`→ ⚠️ 自愈失败：${reason}`);
    writeState(runtime, 'failed', shellVersion, reason);
    return { exitCode: 1, action: 'failed', version: shellVersion };
  }
  if (lock.kind === 'same-target') {
    runtime.log(`→ 同一代（${shellVersion}）的自愈正持锁（${runtime.paths.syncLock}）—— 本次跳过`);
    return noop(shellVersion);
  }
  if (lock.kind === 'other-target') {
    runtime.log('→ 另一代的自愈正持锁，等过一轮仍没抢到 —— 本次跳过（下次启动再试）');
    return noop(shellVersion);
  }
  const owner = lock.owner;
  const heartbeat = startHeartbeat(runtime.paths.syncLock, owner);
  try {
    writeState(runtime, 'syncing', shellVersion, '');
    runtime.log(`→ 自愈：把工坊对齐到基准那一代 ${shellVersion}`);
    try {
      rewriteManifest(runtime.paths.manifest, target.specs, target.primitives);
    } catch {
      const reason = `工坊根清单读不了（${runtime.paths.manifest}）—— 它坏了，先把它修回一份合法 JSON`;
      writeState(runtime, 'failed', shellVersion, reason);
      runtime.log(`→ ⚠️ 自愈失败：${reason}`);
      return { exitCode: 1, action: 'failed', version: shellVersion };
    }
    runtime.log('→ 在工坊里 pnpm install（增量，用 .npmrc 里那份 store/cache）');
    let code = 0;
    try {
      code = await runtime.install({ diy: runtime.paths.diy, logFile: runtime.paths.seedLog, env: envOf(runtime) });
    } catch (error) {
      const reason = messageOf(error);
      writeState(runtime, 'failed', shellVersion, reason);
      runtime.log(`→ ⚠️ 自愈失败：${reason}`);
      return { exitCode: 1, action: 'failed', version: shellVersion };
    }
    const installed = installedOf(runtime.paths);
    if (alignedOf(installed, shellVersion)) {
      writeState(runtime, 'ok', shellVersion, '');
      runtime.log(`→ 自愈完成：工坊与基准同代（${shellVersion}）`);
      return { exitCode: 0, action: 'synced', version: shellVersion };
    }
    const reason = `install 之后复核仍不同代：core=${installed.core === '' ? '读不到' : installed.core} tools=${installed.moduleTools === '' ? '读不到' : installed.moduleTools} shared=${installed.shared === '' ? '读不到' : installed.shared}（目标 ${shellVersion}）`;
    writeState(runtime, 'failed', shellVersion, reason);
    if (code !== 0) runtime.log('→ pnpm install 退出码非 0（上面是它的原话）');
    runtime.log(`→ ⚠️ 自愈失败：${reason}`);
    return { exitCode: 1, action: 'failed', version: shellVersion };
  } finally {
    if (heartbeat !== undefined) clearInterval(heartbeat);
    releaseLock(runtime.paths.syncLock, owner);
  }
}

function rewriteManifest(file: string, specs: WorkshopSpecs, primitives: string | undefined): void {
  const manifest = recordOf(JSON.parse(readFileSync(file, 'utf8')));
  if (manifest === undefined) throw new Error('manifest is not an object');
  const want: Record<string, string> = {
    '@dsh-workbench/core': specs.core,
    '@dsh-workbench/module-tools': specs.moduleTools,
    '@dsh-workbench/shared': specs.shared,
  };
  const dev = { ...(recordOf(manifest['devDependencies']) ?? {}), ...want };
  if (primitives !== undefined && primitives !== '') {
    dev['@deepseek-ai/dsh-client-ui-primitives'] = primitives;
  }
  manifest['devDependencies'] = dev;
  const pnpm = { ...(recordOf(manifest['pnpm']) ?? {}) };
  pnpm['overrides'] = { ...(recordOf(pnpm['overrides']) ?? {}), ...want };
  manifest['pnpm'] = pnpm;
  writeTextFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
}
