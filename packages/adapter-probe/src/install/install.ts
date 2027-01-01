import { existsSync } from 'node:fs';
import { isolatedInstallCommand, isolatedPnpmInstallCommand, toolchainDir } from '@dsh-workbench/adapter-runtime';
import { majorOf } from '@dsh-workbench/shared/host-internal/runtime';
import { pnpmOverrideOf } from '@dsh-workbench/shared/host-internal/profile';
import { desktopPnpmPath, desktopPnpmVersion, type PnpmProcess } from '../toolchain/toolchain.js';

export function opencliInstallCommand(
  proc: PnpmProcess = process,
  exists: (path: string) => boolean = existsSync,
  dir: string = toolchainDir(),
): string {
  if (pnpmOverrideOf(process.env) !== undefined) return isolatedInstallCommand(dir);
  const pnpm = desktopPnpmPath(proc, exists);
  const major = majorOf(desktopPnpmVersion(proc, exists)) ?? 0;
  return pnpm === undefined || (major !== 0 && major < 10)
    ? isolatedInstallCommand(dir)
    : isolatedPnpmInstallCommand(pnpm, dir);
}
