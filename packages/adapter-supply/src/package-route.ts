import { join } from 'node:path';
import type { ResolvedPluginSource, SupplySource } from '@dsh-workbench/shared';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { PackageRoute } from '@dsh-workbench/shared/host-internal/supply';
import { localSpecPathOf } from '@dsh-workbench/shared/host-internal/supply';
import { splitNpmSpec } from '@dsh-workbench/shared/host-internal/data';
import { createPackageRouter } from '@dsh-workbench/shared/host-internal/supply';
import { OPENCLI_MANIFEST_FILE } from '@dsh-workbench/adapter-runtime';
import { registryDshOf } from './registry-declaration.js';
import { resolvePluginSource } from './plugin-source.js';

export const LOCAL_PLUGIN_ENV = 'DSH_WB_OPENCLI_PLUGIN_PATH';
export const PLUGIN_REGISTRY_ENV = 'DSH_WB_OPENCLI_PLUGIN_REGISTRY';

export interface PackageRouteService {
  packageRouteOf(options: {
    readonly spec: string;
    readonly seam?: Seam | undefined;
    readonly registry?: string | undefined;
    readonly force?: boolean;
  }): Promise<PackageRoute | undefined>;
  clear(): void;
}

export function createPackageRoute(): PackageRouteService {
  const router = createPackageRouter({
    manifestFile: OPENCLI_MANIFEST_FILE,
    scratchRoot: (seam) => (seam.runtimeRoot === undefined ? undefined : join(seam.runtimeRoot, 'tmp')),
    dshLookup: (options) => registryDshOf(options),
  });
  return {
    packageRouteOf: (options) => router.packageRouteOf(options),
    clear: () => router.reset(),
  };
}

export function pluginInstallPlan(options: {
  readonly spec: string;
  readonly command: string;
  readonly registry?: string | undefined;
  readonly pluginName?: string | undefined;
}): ResolvedPluginSource {
  const local = localSpecPathOf(options.spec);
  if (local !== undefined) {
    return resolvePluginSource(
      { kind: 'local', env: LOCAL_PLUGIN_ENV },
      { [LOCAL_PLUGIN_ENV]: local },
      { command: options.command },
    );
  }
  const ref = splitNpmSpec(options.spec);
  if (ref === undefined) return { ok: false, problem: 'malformed' };
  const source: SupplySource = {
    kind: 'npm',
    package: ref.name,
    registryEnv: PLUGIN_REGISTRY_ENV,
    ...(options.registry === undefined ? {} : { registryDefault: options.registry }),
  };
  return resolvePluginSource(
    source,
    { [PLUGIN_REGISTRY_ENV]: options.registry },
    {
      command: options.command,
      ...(options.pluginName === undefined ? {} : { plugin: options.pluginName }),
      ...(ref.version === undefined ? {} : { version: ref.version }),
      mode: 'install',
    },
  );
}
