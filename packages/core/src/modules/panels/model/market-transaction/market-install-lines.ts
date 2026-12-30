import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import { hostCommandStep } from '@dsh-workbench/shared/host-internal/data';
import {
  allowLocalSubdep,
  localSubdepIn,
  profilePnpmLineOf,
} from '@dsh-workbench/shared/host-internal/profile';
import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/base';

export function moduleInstallLine(options: {
  readonly spec: string;
  readonly profileDir: string;
  readonly registry?: string | undefined;
}): string {
  return profilePnpmLineOf(options.profileDir, {
    verb: 'add',
    packages: [options.spec],
    saveExact: true,
    ...(options.registry === undefined ? {} : { registry: options.registry }),
  });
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
    const detail = messageOf(error);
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
    input.logger?.warn?.(`[dsh-workbench] 授权本地依赖后仍然失败：${messageOf(error)}`);
    return { handled: true, error };
  }
}

function profileInstallCommand(profileDir: string, mode: string): string {
  return profilePnpmLineOf(profileDir, { verb: 'install', mode });
}

export function profileInstallLine(profileDir: string): string {
  return profileInstallCommand(profileDir, '--frozen-lockfile');
}

export function profileRepairLine(profileDir: string): string {
  return profileInstallCommand(profileDir, '--force');
}
