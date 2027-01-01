import {
  opencliRuntimePathsOf,
  toolchainManifestOf,
  toolchainNpmrcOf,
} from '@dsh-workbench/adapter-runtime';
import { createRequire } from 'node:module';

import { mkdirSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join, sep } from 'node:path';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { WorkshopPaths } from '@dsh-workbench/shared/host-internal/workspace';
import { runtimeRootOf, workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import {
  cmdNameOf,
  hostOsOf,
  pathKeyOf,
  pathWithBinsOf,
  quoteShellArg,
  quoteShellArgFor,
} from '@dsh-workbench/shared/host-internal/platform';
import { pnpmOnPath } from '@dsh-workbench/shared/host-internal/profile';
import { majorOf, writeTextFile } from '@dsh-workbench/shared/host-internal/runtime';
import { workshopPathsOf, workshopSeedPlanOf } from '@dsh-workbench/shared/host-internal/workspace';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import {
  desktopNodeExecutable,
  desktopPnpmPath,
  desktopPnpmVersion,
  ensureToolchain,
  localNpmCache,
} from './toolchain.js';

export type SeedLog = (message: string) => void;

interface RuntimeSeedCorePaths {
  readonly root: string;
  readonly entryDir: string;
  readonly opencliRoot: string;
  readonly opencliBinDir: string;
  readonly opencliBin: string;
  readonly opencliHome: string;
  readonly opencliLibs: string;
  readonly opencliLibsBin: string;
  readonly opencliToolchainDir: string;
}

export type RuntimeSeedPaths = RuntimeSeedCorePaths & {
  readonly workshop: WorkshopPaths['diy'];
  readonly workshopPackages: WorkshopPaths['packages'];
  readonly workshopManifest: WorkshopPaths['manifest'];
};

export interface RuntimeSeedOptions {
  readonly root: string;
  readonly home: string;
  readonly packageRoot: string;
  readonly platform?: NodeJS.Platform | undefined;
  readonly log?: SeedLog;
}

export function opencliBinName(platform?: NodeJS.Platform): string {
  return cmdNameOf('opencli', platform);
}

export function runtimeSeedPaths(root: string, platform?: NodeJS.Platform): RuntimeSeedPaths {
  const opencli = opencliRuntimePathsOf({ root: runtimeRootOf('opencli', root), platform });
  const workshop = workshopPathsOf({ DSH_WORKBENCH_HOME: root });
  return {
    root,
    entryDir: workshop.entryDir,
    opencliRoot: opencli.root,
    opencliBinDir: opencli.binDir,
    opencliBin: opencli.bin,
    opencliHome: opencli.home,
    opencliLibs: opencli.libsPrefix,
    opencliLibsBin: opencli.libsBinDir,
    opencliToolchainDir: opencli.toolchainDir,
    workshop: workshop.diy,
    workshopPackages: workshop.packages,
    workshopManifest: workshop.manifest,
  };
}

export function runtimeSeedRootOf(_ctx: DshHostContext): string | null {
  return workbenchRoot();
}

export function wrapperRootOf(fallbackRoot: string): string {
  try {
    return dirname(createRequire(import.meta.url).resolve('@dsh-workbench/adapter-runtime/package.json'));
  } catch {
    return fallbackRoot;
  }
}

export function isInstalledCopy(packageRoot: string): boolean {
  return packageRoot.split(sep).includes('node_modules');
}

export function opencliWrapperScript(
  packageRoot: string,
  home: string,
  platform?: NodeJS.Platform,
  nodeExecutable?: string | undefined,
): string {
  const script = join(wrapperRootOf(packageRoot), 'bin', 'opencli-isolated.mjs');
  const node = nodeExecutable === undefined || nodeExecutable === '' ? 'node' : nodeExecutable;
  if (hostOsOf(platform) === 'win32') {
    return `@echo off\r\nset "DSH_HOME=${home}"\r\n"${node}" "${script}" %*\r\n`;
  }
  return `#!/bin/sh\nexport DSH_HOME=${quoteShellArg(home)}\nexec ${quoteShellArg(node)} ${quoteShellArg(script)} "$@"\n`;
}

export const runtimeWrapperScript = opencliWrapperScript;

export interface SeedCommand {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly log: string;
}

export function workshopSeedPlan(
  packageRoot: string,
  home: string,
  root: string,
  platform?: NodeJS.Platform,
): { readonly entry: SeedCommand; readonly full: SeedCommand } {
  const plan = workshopSeedPlanOf({ packageRoot, env: { DSH_HOME: home, DSH_WORKBENCH_HOME: root } });
  const script = join(packageRoot, 'scripts', 'seed-workshop.sh');
  const env = plan.env;
  const log = plan.log;
  if (hostOsOf(platform) === 'win32') {
    const launcher = join(packageRoot, 'bin', 'seed-workshop-windows.mjs');
    const windowsEnv = { ...env, ELECTRON_RUN_AS_NODE: '1' };
    return {
      entry: { file: process.execPath, args: [launcher, 'entry', script], env: windowsEnv, log },
      full: { file: process.execPath, args: [launcher, 'full', script], env: windowsEnv, log },
    };
  }
  return {
    entry: { file: 'bash', args: [script, 'entry'], env, log },
    full: { file: 'bash', args: [script], env, log },
  };
}

export interface DetachedOptions {
  readonly label?: string | undefined;
  readonly what?: string | undefined;
}

export function runDetached(
  command: SeedCommand,
  onError: SeedLog,
  seam?: Seam | undefined,
  options: DetachedOptions = {},
): boolean {
  const what = options.what ?? '自举脚本';
  if (seam === undefined) {
    onError(`${what}没有运行（${command.file}）：宿主没给执行缝`);
    return false;
  }
  try {
    const handle = seam.spawn({
      target: { argv: [command.file, ...command.args] },
      intent: { kind: 'host' },
      lifetime: 'host',
      logFile: command.log,
      env: command.env,
      label: options.label ?? 'seed',
    });
    handle.onError((error) => onError(`${what}没有运行（${command.file}）：${String(error)}`));
    return true;
  } catch (error) {
    onError(`${what}没有运行（${command.file}）：${String(error)}`);
    return false;
  }
}

export function prependPath(entryDir: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const key = pathKeyOf(env);
  const current = env[key] ?? '';
  const parts = current.split(delimiter).filter((part) => part !== '');
  if (parts.includes(entryDir)) return false;
  env[key] = pathWithBinsOf(current, [entryDir]);
  return true;
}

async function answersThrough(seam: Seam | undefined, line: string, log: SeedLog): Promise<boolean> {
  if (seam === undefined) return true;
  try {
    const result = await seam.run({ command: line, intent: { kind: 'host' }, timeoutMs: 10_000 });
    return result.exitCode === 0 && /\d+\.\d+\.\d+/.test(`${result.stdout ?? ''}${result.stderr ?? ''}`);
  } catch (error) {
    log(`Desktop 自带的 pnpm 探测出错：${String(error)}`);
    return false;
  }
}


export async function seedWorkbenchToolchain(
  root: string,
  log: SeedLog,
  seam?: Seam | undefined,
  platform?: NodeJS.Platform,
  answers?: ((line: string) => Promise<boolean>) | undefined,
): Promise<void> {
  const bundledPnpm = desktopPnpmPath();
  const bundledNode = desktopNodeExecutable();
  if (bundledNode !== undefined) process.env.DSH_WB_NODE = bundledNode;
  const nodePrefix = bundledNode === undefined ? 'node' : quoteShellArgFor(bundledNode, platform);
  const bundledMajor = majorOf(desktopPnpmVersion()) ?? 0;
  const bundledLine =
    bundledPnpm === undefined ? '' : `${nodePrefix} ${quoteShellArgFor(bundledPnpm, platform)}`;
  const probe =
    answers ??
    (seam === undefined ? undefined : (line: string) => answersThrough(seam, line, log));
  const bundledAnswers =
    bundledPnpm !== undefined && bundledMajor >= 10 && probe !== undefined
      ? await probe(`${bundledLine} --version`)
      : false;
  const bundledUsable = bundledPnpm !== undefined && bundledMajor >= 10 && bundledAnswers;
  let hostLine = '';
  if (bundledPnpm !== undefined && bundledUsable) {
    hostLine = bundledLine;
    log(`pnpm 用 Desktop 自带的：${bundledPnpm}（node: ${nodePrefix}）`);
  } else if (bundledPnpm !== undefined && bundledMajor >= 10) {
    log('Desktop 自带的 pnpm 版本查询没回话，改看 PATH');
  } else if (bundledPnpm !== undefined) {
    log(`Desktop 自带 pnpm 版本低于 10，优先用 PATH 上的 pnpm`);
  }
  if (hostLine === '' && pnpmOnPath()) {
    hostLine = 'pnpm';
    log('pnpm 用 PATH 上的');
  }
  const toolchain = ensureToolchain({ root, log, platform });
  for (const file of toolchain.files) log(`工具链写下 ${file}`);
  if (toolchain.npmDir !== undefined && process.env.npm_config_cache === undefined) {
    process.env.npm_config_cache = localNpmCache(root);
  }
  if (hostLine !== '') {
    process.env.DSH_WB_PNPM = hostLine;
  } else {
    log('警告：没有找到可用的 pnpm。pnpm 是 dsh 的前置依赖；安装或更新模块时会失败。');
  }
}

export function seedRuntimeFiles(options: RuntimeSeedOptions): readonly string[] {
  const platform = options.platform;
  const paths = runtimeSeedPaths(options.root, platform);
  const done: string[] = [];
  try {
    for (const dir of [paths.entryDir, paths.opencliBinDir, paths.opencliHome, paths.opencliLibs, paths.workshopPackages]) {
      mkdirSync(dir, { recursive: true });
    }
    const manifest = join(paths.opencliToolchainDir, 'package.json');
    mkdirSync(paths.opencliToolchainDir, { recursive: true });
    if (readText(manifest) !== toolchainManifestOf()) {
      writeTextFile(manifest, toolchainManifestOf());
      done.push(manifest);
    }
    const npmrc = join(paths.opencliToolchainDir, '.npmrc');
    if (readText(npmrc) !== toolchainNpmrcOf()) {
      writeTextFile(npmrc, toolchainNpmrcOf());
      done.push(npmrc);
    }
    const wanted = opencliWrapperScript(
      options.packageRoot,
      options.home,
      platform,
      desktopNodeExecutable(),
    );
    if (readText(paths.opencliBin) !== wanted) {
      writeTextFile(paths.opencliBin, wanted, { mode: 0o755 });
      done.push(paths.opencliBin);
    }
  } catch (error) {
    options.log?.(`自举没做完：${String(error)}`);
  }
  return done;
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
