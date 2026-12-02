import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { desktopBundledBins } from '../runtime/desktop-runtime.js';
import { runtimeSeedPaths } from './runtime-seed.js';
import { localNpmBin, localNpmCommand, localPnpmBin, localPnpmCommand, toolchainBinDir } from './toolchain.js';

export function managedBinDirsOf(
  root: string,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): readonly string[] {
  const paths = runtimeSeedPaths(root, platform);
  const npmDir = exists(localNpmCommand(root, platform)) ? localNpmBin(root) : undefined;
  const pnpmDir = exists(localPnpmCommand(root, platform)) ? localPnpmBin(root) : undefined;
  return [
    paths.entryDir,
    paths.opencliBinDir,
    join(paths.opencliLibs, 'node_modules', '.bin'),
    toolchainBinDir(root),
    ...(npmDir === undefined ? [] : [npmDir]),
    ...(pnpmDir === undefined ? [] : [pnpmDir]),
    ...desktopBundledBins(),
  ];
}

function separatorOf(platform: NodeJS.Platform): string {
  return platform === 'win32' ? '\\' : '/';
}

function pathKeyOf(path: string, platform: NodeJS.Platform): string {
  const separator = separatorOf(platform);
  const unified = path.trim().replace(/[\\/]+/g, '/');
  const trimmed = unified.length > 1 ? unified.replace(/\/+$/, '') : unified;
  const key = trimmed.split('/').join(separator);
  return platform === 'win32' ? key.toLowerCase() : key;
}

export function pathInManagedBins(
  path: string,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (path.trim() === '') return false;
  const target = pathKeyOf(path, platform);
  const separator = separatorOf(platform);
  return dirs.some((dir) => {
    const base = pathKeyOf(dir, platform);
    return target === base || target.startsWith(`${base}${separator}`);
  });
}
