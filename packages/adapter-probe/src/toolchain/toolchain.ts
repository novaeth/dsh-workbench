import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { quoteShellArg, quoteShellArgFor } from '@dsh-workbench/shared/host-internal/platform';
import { withDirLockSync, writeTextFile } from '@dsh-workbench/shared/host-internal/runtime';
import { hostSurface } from '../runtime/platform.js';
import { desktopNodeExecutable, desktopPnpmPath } from '../runtime/desktop-runtime.js';

export { desktopBundledBins, desktopNodeExecutable, desktopPnpmPath, desktopPnpmVersion, desktopResourcesDir, desktopRuntimeEnv, desktopRuntimeEnvPath } from '../runtime/desktop-runtime.js';
export type { PnpmProcess } from '../runtime/desktop-runtime.js';

export interface ToolchainProcess {
  readonly versions: { readonly electron?: string | undefined; readonly node?: string | undefined };
  readonly execPath: string;
  readonly resourcesPath?: string | undefined;
}

export interface ToolchainOptions {
  readonly root: string;
  readonly proc?: ToolchainProcess | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly log?: ((message: string) => void) | undefined;
}

export interface ToolchainResult {
  readonly pathDir?: string | undefined;
  readonly npmDir?: string | undefined;
  readonly files: readonly string[];
}


export function localNpmRoot(root: string): string {
  return join(root, 'npm');
}

export function localNpmBin(root: string): string {
  return join(localNpmRoot(root), 'node_modules', '.bin');
}

export function localNpmCache(root: string): string {
  return join(root, 'npm-cache');
}

export function localNpmCommand(root: string, platform: NodeJS.Platform = process.platform): string {
  return join(localNpmBin(root), platform === 'win32' ? 'npm.cmd' : 'npm');
}

export interface LocalNpmProvision {
  readonly ok: boolean;
  readonly detail: string;
  readonly binDir?: string | undefined;
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function desktopNodeOf(
  proc: ToolchainProcess = process,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): { readonly desktop: boolean; readonly path?: string } {
  if (hostSurface({ proc }).deployment !== 'desktop') return { desktop: false };
  const resources = proc.resourcesPath;
  if (resources === undefined || resources === '') return { desktop: true };
  const path = join(
    resources,
    'runtime',
    'primary-runtime',
    'dependencies',
    'node',
    'bin',
    platform === 'win32' ? 'node.exe' : 'node',
  );
  return exists(path) ? { desktop: true, path } : { desktop: true };
}

export function desktopNodeShim(
  proc: ToolchainProcess = process,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): string | undefined {
  const found = desktopNodeOf(proc, platform, exists);
  if (!found.desktop) return undefined;
  const node = found.path;
  if (platform === 'win32') {
    return node === undefined
      ? `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${proc.execPath}" %*\r\n`
      : `@echo off\r\n"${node}" %*\r\n`;
  }
  return node === undefined
    ? `#!/bin/sh\nexec env ELECTRON_RUN_AS_NODE=1 ${quoteShellArg(proc.execPath)} "$@"\n`
    : `#!/bin/sh\nexec ${quoteShellArg(node)} "$@"\n`;
}

export function toolchainBinDir(root: string): string {
  return join(root, 'bin', 'desktop');
}

export function desktopPnpmShim(proc: ToolchainProcess, exists: (path: string) => boolean, platform: NodeJS.Platform): string | undefined {
  const pnpm = desktopPnpmPath(proc, exists);
  if (pnpm === undefined) return undefined;
  const node = desktopNodeExecutable(proc, exists);
  if (platform === 'win32') {
    const runner = node === undefined ? proc.execPath : node;
    return `@echo off\r\n"${runner}" "${pnpm}" %*\r\n`;
  }
  const runner = node === undefined ? quoteShellArgFor(proc.execPath, platform) : quoteShellArgFor(node, platform);
  return `#!/bin/sh\nexec ${runner} ${quoteShellArgFor(pnpm, platform)} "$@"\n`;
}

export function ensureToolchain(options: ToolchainOptions): ToolchainResult {
  const platform = options.platform ?? process.platform;
  const shim = desktopNodeShim(options.proc ?? process, platform);
  if (shim === undefined) return { files: [] };
  const pathDir = toolchainBinDir(options.root);
  const file = join(pathDir, platform === 'win32' ? 'node.cmd' : 'node');
  const pnpmShim = desktopPnpmShim(options.proc ?? process, existsSync, platform);
  const pnpmFile = join(pathDir, platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
  const files = withDirLockSync(
    pathDir,
    () => {
      const written: string[] = [];
      if (readText(file) !== shim) {
        rmSync(file, { force: true });
        writeTextFile(file, shim, { mode: 0o755 });
        written.push(file);
      }
      if (pnpmShim !== undefined && readText(pnpmFile) !== pnpmShim) {
        rmSync(pnpmFile, { force: true });
        writeTextFile(pnpmFile, pnpmShim, { mode: 0o755 });
        written.push(pnpmFile);
      }
      return written;
    },
    { waitMs: 1_000, pollMs: 50, realpath: false },
  );
  const npmDir = existsSync(localNpmCommand(options.root, platform)) ? localNpmBin(options.root) : undefined;
  return {
    pathDir,
    ...(npmDir === undefined ? {} : { npmDir }),
    files,
  };
}
