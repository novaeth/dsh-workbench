import { allowLocalSubdep, hostCommandStep, localSubdepIn, profilePnpmCommand, quoteShellArg } from '@dsh-workbench/shared/host-internal';
import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal';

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

export async function retryLocalSubdep(input: {
  readonly profileDir: string;
  readonly output: string;
  readonly run: () => Promise<void>;
  readonly logger?: { readonly warn?: ((message: string) => void) | undefined } | undefined;
}): Promise<{ readonly handled: boolean; readonly error?: unknown }> {
  const dep = localSubdepIn(input.output);
  if (dep === undefined) return { handled: false };
  try {
    await allowLocalSubdep(input.profileDir, dep);
    input.logger?.warn?.(`[dsh-workbench] 配置里有本地依赖被 pnpm 拒绝（${dep.parent} -> ${dep.child}），已授权后重试`);
    await input.run();
    return { handled: true };
  } catch (error) {
    input.logger?.warn?.(`[dsh-workbench] 授权本地依赖后仍然失败：${error instanceof Error ? error.message : String(error)}`);
    return { handled: true, error };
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
