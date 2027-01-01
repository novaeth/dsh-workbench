import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { sameRegistry } from '@dsh-workbench/shared/host-internal/supply';
import { join } from 'node:path';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { BundleManager, RegistryNotebook } from '@dsh-workbench/shared/host-internal/adapters';
import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/plugin';
import type { ProfileReload } from '@dsh-workbench/shared/host-internal/profile';
import { registryFailure, scopeOf } from '@dsh-workbench/shared/host-internal/adapters';
import { hostCommandStep, PlanStepError } from '@dsh-workbench/shared/host-internal/data';
import { profilePnpmLineOf } from '@dsh-workbench/shared/host-internal/profile';
import {
  forgetPackageSource,
  forgetUserRegistry,
  packageSourceOf,
  rememberPackageSource,
} from '@dsh-workbench/shared/host-internal/supply';
import { effectiveRegistryOf, managerDefaultRegistryOf } from '@/shared/api/host/market/effective-registry';
import { retryLocalSubdep, type InstallRunOptions } from './market-install-run';
import type { SyncRowsSnapshot } from '../market-routes/market-route';
import type { ActionProgressReport } from './market-types';

export interface RemoveBundleOptions {
  readonly manager: BundleManager;
  readonly pkg: string;
  readonly profileDir?: string | null | undefined;
  readonly registryFix: RegistryFixDeps;
  readonly logger?: { warn?(message: string): void } | undefined;
  readonly queue?: MarketRemoveQueue | undefined;
}

export interface MarketRemoveQueue {
  run<T>(operation: () => Promise<T>): Promise<T>;
}

export function createMarketRemoveQueue(): MarketRemoveQueue {
  let chain: Promise<unknown> = Promise.resolve();
  return {
    run: <T>(operation: () => Promise<T>) => {
      const run = chain.then(operation, operation);
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

function forgetSource(options: RemoveBundleOptions): void {
  const dir = options.profileDir;
  if (dir === undefined || dir === null) return;
  try {
    forgetPackageSource(dir, options.pkg);
    forgetUserRegistry(dir, options.pkg);
  } catch (error) {
    options.logger?.warn?.(`[dsh-workbench] 清 ${options.pkg} 的来源记录失败：${String(error)}`);
  }
}

function swapScopeFor(options: RemoveBundleOptions): (() => void) | undefined {
  const dir = options.profileDir;
  const notebook = options.registryFix.registries;
  if (dir === undefined || dir === null || notebook?.swapScope === undefined) return undefined;
  const source = packageSourceOf(dir, options.pkg);
  const scope = scopeOf(options.pkg);
  if (source === undefined || scope === null) return undefined;
  try {
    return notebook.swapScope(scope, source.registry);
  } catch (error) {
    options.logger?.warn?.(
      `[dsh-workbench] 临时把 ${scope} 指到 ${source.registry} 失败，卸载照走：${String(error)}`,
    );
    return undefined;
  }
}

async function removeOnce(options: RemoveBundleOptions): Promise<BundleChange> {
  const { manager, pkg, registryFix, logger } = options;
  const first = await manager.remove(pkg);
  if (first === null) throw new Error('插件管理器回的卸载结果看不懂。');
  const settled = await retryAfterRegistryFix(registryFix, manager, pkg, first);
  if (settled.application !== 'failed' && settled.application !== 'cancelled') {
    forgetSource(options);
    return settled;
  }
  const put = await manager.setEnabled?.(pkg, true);
  logger?.warn?.(
    `[dsh-workbench] ${pkg} 卸载失败（${settled.errorCode ?? settled.application}）：已把对应行放回名单，避免留下「已安装但未启用」的状态`,
  );
  return put ?? settled;
}

export function removeDshBundle(options: RemoveBundleOptions): Promise<BundleChange> {
  const queue = options.queue ?? createMarketRemoveQueue();
  return queue.run(async () => {
    const restore = swapScopeFor(options);
    try {
      return await removeOnce(options);
    } finally {
      try {
        restore?.();
      } catch (error) {
        options.logger?.warn?.(`[dsh-workbench] 还原 .npmrc 失败：${String(error)}`);
      }
    }
  });
}

export interface RemoveModuleRowOptions {
  readonly profileDir: string;
  readonly pkg: string;
  readonly runAll: (steps: readonly PluginPlanStep[], options?: InstallRunOptions) => Promise<void>;
  readonly report?: ActionProgressReport | undefined;
  readonly syncRows: (() => SyncRowsSnapshot | undefined) | undefined;
  readonly reconcile?: ((rows: readonly string[]) => Promise<ProfileReload>) | undefined;
  readonly logger?: { warn?(message: string): void } | undefined;
}

export async function removeWorkbenchModule(options: RemoveModuleRowOptions): Promise<BundleChange> {
  const line = profilePnpmLineOf(options.profileDir, { verb: 'remove', packages: [options.pkg] });
  const linked = join(options.profileDir, 'node_modules', options.pkg);
  const reportOptions =
    options.report === undefined ? undefined : { report: options.report, source: 'bundle-remove' };
  const run = (): Promise<void> =>
    options.runAll([hostCommandStep({ kind: 'run', line }), { kind: 'remove', path: linked }], reportOptions);
  try {
    await run();
  } catch (error) {
    options.logger?.warn?.(`[dsh-workbench] ${options.pkg} 卸载命令没跑成，检查本地依赖授权后重试`);
    const failure = error instanceof Error ? (error as { failure?: { output?: unknown } }).failure : undefined;
    const detail = typeof failure?.output === 'string' ? failure.output : '';
    const output = [
      messageOf(error),
      error instanceof PlanStepError ? error.output : '',
      detail,
    ].join('\n');
    const local = await retryLocalSubdep({
      profileDir: options.profileDir,
      output,
      run,
      ...(options.logger === undefined ? {} : { logger: options.logger }),
    });
    const failed = local.error ?? error;
    if (local.error !== undefined || !local.handled) {
      return {
        application: 'failed',
        stage: 'remove',
        changed: false,
        target: options.pkg,
        errorCode: 'operation-error',
        errorDetail: messageOf(failed),
      };
    }
  }
  let removed: readonly string[];
  try {
    removed = options.syncRows?.()?.removed ?? [];
  } catch (error) {
    const detail = messageOf(error);
    options.logger?.warn?.(`[dsh-workbench] ${options.pkg} 已从 profile 卸载，但模块行没有删除：${detail}`);
    return {
      application: 'failed',
      stage: 'remove',
      changed: true,
      target: options.pkg,
      errorCode: 'module-row-remove-failed',
      errorDetail: `cordis.patch.yml: ${detail}`,
    };
  }
  const reload =
    options.reconcile === undefined || removed.length === 0
      ? { applied: true }
      : await options.reconcile(removed).catch((error: unknown) => {
          const detail = messageOf(error);
          options.logger?.warn?.(`[dsh-workbench] ${options.pkg} 已卸载，但没有热卸载：${detail}`);
          return { applied: false };
        });
  return {
    application: reload.applied ? 'applied' : 'restart-required',
    stage: 'remove',
    changed: true,
    target: options.pkg,
    ...(reload.reason === undefined ? {} : { restartReason: reload.reason }),
  };
}

export interface RegistryFixDeps {
  readonly registries?: RegistryNotebook | undefined;
  readonly profileDir?: string | null | undefined;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
}

export async function rememberInstalledSource(
  deps: RegistryFixDeps,
  manager: BundleManager,
  pkg: string,
  registry: string | undefined,
  version?: string | undefined,
): Promise<void> {
  const { registries, profileDir, logger } = deps;
  const wanted = registry?.trim() ?? '';
  if (wanted === '') return;
  if (profileDir !== undefined && profileDir !== null && version !== undefined && version.trim() !== '') {
    try {
      rememberPackageSource(profileDir, pkg, { version, registry: wanted });
    } catch (error) {
      logger?.warn?.(`[dsh-workbench] 记 ${pkg} 这次的来源失败：${String(error)}`);
    }
  }
  if (registries === undefined) return;
  const scope = scopeOf(pkg);
  if (scope === null) return;
  const known = await effectiveRegistryOf({ managerDefault: managerDefaultRegistryOf(manager) });
  if (known !== undefined && sameRegistry(known, wanted)) return;
  try {
    const added = registries.remember([{ scope, registry: wanted }]);
    if (added.length > 0) {
      logger?.info?.(`[dsh-workbench] 把 ${added.join('、')} 记进 profile 的 .npmrc（卸载只认 pnpm 的配置）`);
    }
  } catch (error) {
    logger?.warn?.(`[dsh-workbench] 记这个 scope 的源失败：${String(error)}`);
  }
}

export async function retryAfterRegistryFix(
  deps: RegistryFixDeps,
  manager: BundleManager,
  pkg: string,
  change: BundleChange,
): Promise<BundleChange> {
  const { registries, logger } = deps;
  if (registries === undefined || !registryFailure(change)) return change;
  const known = await effectiveRegistryOf({ managerDefault: managerDefaultRegistryOf(manager) });
  const missing = registries.sources().filter((entry) => !sameRegistry(entry.registry, known ?? null));
  if (missing.length === 0) return change;
  let added: readonly string[];
  try {
    added = registries.remember(missing);
  } catch (error) {
    logger?.warn?.(`[dsh-workbench] 卸 ${pkg} 撞上源，但补配置失败：${String(error)}`);
    return change;
  }
  if (added.length === 0) return change;
  logger?.warn?.(`[dsh-workbench] 卸 ${pkg} 撞上源：补 ${added.join('、')} 后重试一次`);
  const again = await manager.remove(pkg).catch((error: unknown) => {
    logger?.warn?.(`[dsh-workbench] 卸 ${pkg} 重试仍失败：${String(error)}`);
    return null;
  });
  return again ?? change;
}
