import { existsSync } from 'node:fs';
import { isolatedInstallCommand, isolatedPnpmInstallCommand, toolchainDir } from '@dsh-workbench/adapter-runtime';
import { desktopPnpmPath, desktopPnpmVersion, type PnpmProcess } from '../toolchain/toolchain.js';

export function opencliInstallCommand(
  proc: PnpmProcess = process,
  exists: (path: string) => boolean = existsSync,
  dir: string = toolchainDir(),
): string {
  const override = process.env.DSH_WB_PNPM?.trim();
  if (override !== undefined && override !== '') return isolatedInstallCommand(dir);
  const pnpm = desktopPnpmPath(proc, exists);
  const major = Number(desktopPnpmVersion(proc, exists)?.split('.')[0] ?? '0');
  return pnpm === undefined || (major !== 0 && major < 10)
    ? isolatedInstallCommand(dir)
    : isolatedPnpmInstallCommand(pnpm, dir);
}
