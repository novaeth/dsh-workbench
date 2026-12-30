import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { BundleManager } from '@dsh-workbench/shared/host-internal/adapters';
import { registryFailure, scopeOf } from '@dsh-workbench/shared/host-internal/adapters';
import { sameRegistry } from '@dsh-workbench/shared/host-internal/base';
import type { RegistryNotebook } from '@dsh-workbench/shared/host-internal/adapters';
import { rememberPackageSource } from '@dsh-workbench/shared/host-internal/supply';
import { effectiveRegistryOf, managerDefaultRegistryOf } from '@/shared/api/host/market/effective-registry';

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
  const again = await manager.remove(pkg).catch(() => null);
  return again ?? change;
}
