import type { Seam, SupplyPort } from '@dsh-workbench/shared/host';
import {
  cliCatalogPath,
  currentInstallModel,
  detachLibsOpencliPeer,
  ensureLibsBinOnPath,
  ensureLibsOpencliPeer,
  ensureLibsPrefix,
  installedUserAdapterSites,
  isolatedHome,
  libInstallCommand,
  libUninstallCommand,
  libsPrefix,
  vendorPluginsDir,
  vendorPrefix,
} from '@dsh-workbench/adapter-runtime';
import { isolatedRoot } from '@dsh-workbench/adapter-runtime';

import { createRegistryNotebook, isNewerVersion } from '@dsh-workbench/adapter-profile';
import { latestVersion, missingReleaseParts, probeRelease, versionManifestOf } from '../probe/release-port.js';
import { opencliInstallCommand } from '../install/install.js';
import { startSelfUpdate } from '../self-update/self-update.js';
import { selfUpdateCliFor } from '../self-update/self-update-cli.js';
import { recoveryCommand, type SelfUpdateRequest } from '../self-update/self-update-plan.js';
import { adapterPluginSitesOf } from '../probe/runtime-list.js';
import {
  declarationGaps,
  declarationRefusalOf,
  moduleDeclarationOf,
  packageRouteOf,
  pathDeclarationOf,
  pluginInstallPlan,
  profileDirOf,
  profileModules,
  readInstalledModule,
  readProfilePackage,
  registryDeclarationOf,
  resolvePluginSource,
  splitNpmSpec,
  unreadableModules,
} from '@dsh-workbench/adapter-supply';
import { PLUGIN_ID, hostOsOf, readBundleManager, refusalReason } from '@dsh-workbench/shared/host';
import { OPENCLI_MANIFEST_FILE, OPENCLI_RUNTIME_FIELD } from '@dsh-workbench/adapter-runtime';

export interface ProbeSupplyOptions {
  readonly seam?: Seam | undefined;
  readonly command?: string | undefined;
}

export function createSupplyPort(options: ProbeSupplyOptions = {}): SupplyPort {
  const seam = options.seam;
  const profilePort = { profileDirOf, profileModules, readBundleManager, refusalReason, readInstalledModule, readProfilePackage, unreadableModules };
  const registryPort = { createRegistryNotebook, declarationGaps, moduleDeclarationOf, registryDeclarationOf, pathDeclarationOf, declarationRefusalOf };
  const releasePort = { splitNpmSpec, latestVersion, missingReleaseParts, isNewerVersion, pluginInstallPlan, packageRouteOf, probeRelease, versionManifestOf, resolvePluginSource };
  const libPort = { libInstallCommand, libUninstallCommand };
  const port = {
    isolatedRoot,
    isolatedHome,
    pluginPackagePrefix: () => 'opencli-plugin-',
    pluginManifestFile: () => OPENCLI_MANIFEST_FILE,
    pluginRuntimeField: () => OPENCLI_RUNTIME_FIELD,
    cliCatalogPath,
    vendorPluginsDir,
    installedPluginSites: async () => {
      if (currentInstallModel() !== 'adapter') return undefined;
      const fallback = installedUserAdapterSites().map((site) => ({
        name: site.name,
        version: site.version,
        commands: site.commands,
      }));
      if (seam === undefined || fallback.length === 0) return fallback;
      const listed = await adapterPluginSitesOf({
        seam,
        command: options.command ?? 'opencli',
        platform: hostOsOf(),
      });
      return listed.ok ? listed.sites : fallback;
    },
    buildPolicyDirs: () => [vendorPrefix(), libsPrefix()],
    runtimeInstallCommand: opencliInstallCommand,
    beforeLibInstall() {
      ensureLibsPrefix();
      detachLibsOpencliPeer();
    },
    afterLibInstall() {
      ensureLibsOpencliPeer();
      ensureLibsBinOnPath();
    },
    ...profilePort,
    ...registryPort,
    ...releasePort,
    ...libPort,
    recoveryCommand: (options: { readonly profile: string; readonly version: string }) =>
      recoveryCommand({ profile: options.profile, pkg: PLUGIN_ID, version: options.version, cli: selfUpdateCliFor(options.profile) }),
    startSelfUpdate: (request: SelfUpdateRequest, onError: (message: string) => void) =>
      startSelfUpdate(request, onError, seam),
  };
  return { ...port, env: port, modules: port };
}
