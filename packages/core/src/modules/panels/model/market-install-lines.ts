import { hostCommandStep, profilePnpmCommand, quoteShellArg } from '@dsh-workbench/shared/host';
import type { PluginPlanStep } from '@dsh-workbench/shared/host';

export function moduleInstallLine(options: {
  readonly spec: string;
  readonly profileDir: string;
  readonly registry?: string | undefined;
}): string {
  const pnpm = profilePnpmCommand(options.profileDir);
  const prefix = [pnpm.command, ...pnpm.args].map(quoteShellArg).join(' ');
  const store = pnpm.storeDir === undefined ? '' : ` --store-dir ${quoteShellArg(pnpm.storeDir)}`;
  const registry = options.registry === undefined ? '' : ` --registry ${quoteShellArg(options.registry)}`;
  return `${prefix} add --dir ${quoteShellArg(options.profileDir)} ${quoteShellArg(options.spec)} --save-exact${store}${registry}`;
}

interface RealignDeps {
  readonly profileDir?: string | null | undefined;
  readonly runAll: (steps: readonly PluginPlanStep[]) => Promise<void>;
  readonly logger?: { readonly warn?: ((message: string) => void) | undefined } | undefined;
}

export async function realignProfile(deps: RealignDeps, pkg: string): Promise<void> {
  const dir = deps.profileDir;
  if (dir === undefined || dir === null) return;
  try {
    await deps.runAll([hostCommandStep({ kind: 'run', line: profileInstallLine(dir) })]);
    deps.logger?.warn?.(`[dsh-workbench] ${pkg} 安装失败，已按 lockfile 重装工作台配置`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    deps.logger?.warn?.(`[dsh-workbench] ${pkg} 安装失败，按 lockfile 重装工作台配置也失败：${detail}`);
  }
}

function profileInstallCommand(profileDir: string, mode: string): string {
  const pnpm = profilePnpmCommand(profileDir);
  const prefix = [pnpm.command, ...pnpm.args].map(quoteShellArg).join(' ');
  const store = pnpm.storeDir === undefined ? '' : ` --store-dir ${quoteShellArg(pnpm.storeDir)}`;
  return `${prefix} install ${mode} --dir ${quoteShellArg(profileDir)}${store}`;
}

export function profileInstallLine(profileDir: string): string {
  return profileInstallCommand(profileDir, '--frozen-lockfile');
}

export function profileRepairLine(profileDir: string): string {
  return profileInstallCommand(profileDir, '--force');
}
