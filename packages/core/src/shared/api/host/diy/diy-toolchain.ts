import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runtimeNodePath } from '@dsh-workbench/shared/host-internal/runtime';

export interface ToolchainLocation {
  readonly bin: string;
  readonly dir: string;
}

export function toolchainBinOf(root: string): string | null {
  const bin = join(root, 'node_modules', '.bin', 'dsh-wb-module');
  if (existsSync(bin)) return bin;
  const script = join(root, 'node_modules', '@dsh-workbench', 'module-tools', 'bin', 'dsh-wb-module.mjs');
  return existsSync(script) ? script : null;
}

export function toolchainBinAmong(root: string, dirs: readonly string[]): string | null {
  const direct = toolchainBinOf(root);
  if (direct !== null) return direct;
  for (const dir of dirs) {
    const bin = toolchainBinOf(dir);
    if (bin !== null) return bin;
  }
  return null;
}

export function toolchainArgvOf(bin: string): readonly string[] {
  return bin.endsWith('.mjs') ? [runtimeNodePath(), bin] : [bin];
}

export function toolchainStampOf(bin: string): string {
  const stat = statSync(bin, { throwIfNoEntry: false });
  return stat === undefined ? 'missing' : `${String(stat.mtimeMs)}:${String(stat.size)}`;
}

export function toolchainIn(root: string, dirs: readonly string[]): ToolchainLocation | null {
  const bin = toolchainBinAmong(root, dirs);
  if (bin === null) return null;
  const dir = [root, ...dirs].find((one) => toolchainBinOf(one) === bin) ?? root;
  return { bin, dir };
}