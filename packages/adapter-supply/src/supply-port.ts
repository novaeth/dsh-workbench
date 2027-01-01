import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { refusalReason, splitNpmSpec } from '@dsh-workbench/shared/host-internal/data';
import type { EnvSupplyPort, ModulePort, SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import { createRegistryNotebook, readBundleManager } from '@dsh-workbench/shared/host-internal/profile';
import { isNewerVersion } from '@dsh-workbench/shared/host-internal/runtime';
import {
  createReleaseProbe,
  createRegistryLookup,
  profileDirOf,
  rosterOf,
} from '@dsh-workbench/shared/host-internal/supply';
import { declarationRefusalOf, pathDeclarationOf } from '@dsh-workbench/shared/host-internal/unit';

const NO_PLUGINS = { ok: false, problem: 'not-declared' } as const;

export type SupplyPortOverrides = Partial<EnvSupplyPort> &
  Partial<ModulePort> & {
    readonly isolatedRoot: ModulePort['isolatedRoot'];
    readonly isolatedHome: ModulePort['isolatedHome'];
  };

function optionalEntries<T extends object>(values: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [key, value] of Object.entries(values) as [keyof T, T[keyof T]][]) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function createSupplyPort(overrides: SupplyPortOverrides): SupplyPort {
  const release = createReleaseProbe();
  const registry = createRegistryLookup();
  const env: EnvSupplyPort = {
    resolvePluginSource: overrides.resolvePluginSource ?? (() => NO_PLUGINS),
    libInstallCommand: overrides.libInstallCommand ?? (() => ''),
    libUninstallCommand: overrides.libUninstallCommand ?? (() => ''),
    pluginInstallPlan: overrides.pluginInstallPlan ?? (() => NO_PLUGINS),
    recoveryCommand:
      overrides.recoveryCommand ??
      ((options) => `dsh plugin --profile ${options.profile} add ${PLUGIN_ID}@${options.version}`),
    latestVersion: overrides.latestVersion ?? release.latestVersion,
    missingReleaseParts: overrides.missingReleaseParts ?? release.missingReleaseParts,
    probeRelease: overrides.probeRelease ?? release.probeRelease,
    versionManifestOf: overrides.versionManifestOf ?? release.versionManifestOf,
    splitNpmSpec: overrides.splitNpmSpec ?? splitNpmSpec,
  };
  const modules: ModulePort = {
    isolatedRoot: overrides.isolatedRoot,
    isolatedHome: overrides.isolatedHome,
    ...optionalEntries({
      pluginPackagePrefix: overrides.pluginPackagePrefix,
      pluginManifestFile: overrides.pluginManifestFile,
      cliCatalogPath: overrides.cliCatalogPath,
      vendorPluginsDir: overrides.vendorPluginsDir,
      installedPluginSites: overrides.installedPluginSites,
      buildPolicyDirs: overrides.buildPolicyDirs,
      runtimeInstallCommand: overrides.runtimeInstallCommand,
    }),
    beforeLibInstall: overrides.beforeLibInstall ?? (() => undefined),
    afterLibInstall: overrides.afterLibInstall ?? (() => undefined),
    profileDirOf: overrides.profileDirOf ?? profileDirOf,
    installedRoster: overrides.installedRoster ?? rosterOf,
    readBundleManager: overrides.readBundleManager ?? readBundleManager,
    createRegistryNotebook: overrides.createRegistryNotebook ?? createRegistryNotebook,
    registryDeclarationOf: overrides.registryDeclarationOf ?? registry.registryDeclarationOf,
    pathDeclarationOf: overrides.pathDeclarationOf ?? pathDeclarationOf,
    declarationRefusalOf: overrides.declarationRefusalOf ?? declarationRefusalOf,
    refusalReason: overrides.refusalReason ?? refusalReason,
    packageRouteOf: overrides.packageRouteOf ?? (async () => undefined),
    isNewerVersion: overrides.isNewerVersion ?? isNewerVersion,
    startSelfUpdate:
      overrides.startSelfUpdate ??
      ((request) => ({
        started: false,
        paths: {
          dir: `${request.dshHome}/self-update`,
          planFile: '',
          marker: '',
          log: '',
          versionsDir: '',
        },
        forward: '',
      })),
  };
  return { env, modules };
}
