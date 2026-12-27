import { PLUGIN_ID } from '../../config/constants.js';
import { refusalReason, splitNpmSpec } from '../data/spec.js';
import { createRegistryNotebook } from '../profile/profile-registries.js';
import { readBundleManager } from '../profile/bundle-manager.js';
import { isNewerVersion } from '../runtime/version/version.js';
import { createReleaseProbe } from '../supply/release/release-probe.js';
import { createRegistryLookup } from '../supply/npm/registry-declaration.js';
import {
  declarationGaps,
  moduleDeclarationOf,
  profileDirOf,
  profileModules,
  readInstalledModule,
  readProfilePackage,
} from '../supply/install/installed-module.js';
import { declarationRefusalOf, pathDeclarationOf } from '../unit/face/local-declaration.js';
import type { EnvSupplyPort, ModulePort, SupplyPort } from './port-types.js';

const NO_PLUGINS = { ok: false, problem: 'not-declared' } as const;

export type SupplyPortOverrides = Partial<EnvSupplyPort> &
  Partial<ModulePort> & {
    readonly isolatedRoot: ModulePort['isolatedRoot'];
    readonly isolatedHome: ModulePort['isolatedHome'];
  };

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
    ...(overrides.pluginPackagePrefix === undefined ? {} : { pluginPackagePrefix: overrides.pluginPackagePrefix }),
    ...(overrides.pluginManifestFile === undefined ? {} : { pluginManifestFile: overrides.pluginManifestFile }),
    ...(overrides.cliCatalogPath === undefined ? {} : { cliCatalogPath: overrides.cliCatalogPath }),
    ...(overrides.vendorPluginsDir === undefined ? {} : { vendorPluginsDir: overrides.vendorPluginsDir }),
    ...(overrides.installedPluginSites === undefined ? {} : { installedPluginSites: overrides.installedPluginSites }),
    ...(overrides.buildPolicyDirs === undefined ? {} : { buildPolicyDirs: overrides.buildPolicyDirs }),
    ...(overrides.runtimeInstallCommand === undefined
      ? {}
      : { runtimeInstallCommand: overrides.runtimeInstallCommand }),
    beforeLibInstall: overrides.beforeLibInstall ?? (() => undefined),
    afterLibInstall: overrides.afterLibInstall ?? (() => undefined),
    profileDirOf: overrides.profileDirOf ?? profileDirOf,
    profileModules: overrides.profileModules ?? profileModules,
    readInstalledModule: overrides.readInstalledModule ?? readInstalledModule,
    readProfilePackage: overrides.readProfilePackage ?? readProfilePackage,
    readBundleManager: overrides.readBundleManager ?? readBundleManager,
    createRegistryNotebook: overrides.createRegistryNotebook ?? createRegistryNotebook,
    ...(overrides.unreadableModules === undefined ? {} : { unreadableModules: overrides.unreadableModules }),
    declarationGaps: overrides.declarationGaps ?? declarationGaps,
    moduleDeclarationOf: overrides.moduleDeclarationOf ?? moduleDeclarationOf,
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
