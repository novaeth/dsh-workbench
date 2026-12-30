import type { BundleRegistries } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { type BundleManager } from '@dsh-workbench/shared/host-internal/adapters';
import { userRegistryOf } from '@dsh-workbench/shared/host-internal/supply';

export interface EffectiveRegistryAsk {
  readonly explicit?: string | undefined;
  readonly pkg?: string | undefined;
  readonly profileDir?: string | null | undefined;
  readonly installed?: { readonly registry?: string | undefined } | undefined;
  readonly managerDefault: () => Promise<string | undefined>;
}

export interface EffectiveRegistryDeps {
  readonly recordedOf?: ((profileDir: string, pkg: string) => string | undefined) | undefined;
}

type RegistryManager = Pick<BundleManager, 'registries'>;

export function managerRegistriesOf(manager: RegistryManager): Promise<BundleRegistries | null> {
  return manager.registries();
}

export async function managerResolvedRegistryOf(manager: RegistryManager): Promise<string | undefined> {
  return (await manager.registries())?.resolved ?? undefined;
}

export function managerDefaultRegistryOf(manager: RegistryManager): () => Promise<string | undefined> {
  return () => managerResolvedRegistryOf(manager);
}

export async function effectiveRegistryOf(
  ask: EffectiveRegistryAsk,
  deps: EffectiveRegistryDeps = {},
): Promise<string | undefined> {
  if (ask.explicit !== undefined) return ask.explicit;
  const pkg = (ask.pkg ?? '').trim();
  const dir = ask.profileDir ?? null;
  if (pkg !== '' && dir !== null) {
    const recorded = (deps.recordedOf ?? userRegistryOf)(dir, pkg);
    if (recorded !== undefined) return recorded;
  }
  const installed = ask.installed?.registry;
  if (installed !== undefined) return installed;
  try {
    return await ask.managerDefault();
  } catch {
    return undefined;
  }
}
