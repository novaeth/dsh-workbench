import { userRegistryOf } from '@dsh-workbench/shared/host-internal';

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
