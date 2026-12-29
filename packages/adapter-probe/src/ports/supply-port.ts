import type { Seam, SupplyPort } from '@dsh-workbench/shared/host-internal';
import {
  PLUGIN_ID,
  createSupplyPort as sharedSupplyPort,
  hostOsOf,
} from '@dsh-workbench/shared/host-internal';
import {
  OPENCLI_MANIFEST_FILE,
  cliCatalogPath,
  detachLibsOpencliPeer,
  ensureLibsBinOnPath,
  ensureLibsOpencliPeer,
  ensureLibsPrefix,
  isolatedHome,
  isolatedRoot,
  libInstallCommand,
  libUninstallCommand,
  libsPrefix,
  vendorPluginsDir,
  vendorPrefix,
} from '@dsh-workbench/adapter-runtime';
import {
  packageRouteOf,
  pluginInstallPlan,
  readPluginSites,
  registryDeclarationOf,
  resolvePluginSource,
} from '@dsh-workbench/adapter-supply';
import { createProbeInstanceState, type ProbeInstanceState } from '../probe/probe-instance.js';
import { opencliInstallCommand } from '../install/install.js';
import { startSelfUpdate } from '../self-update/self-update.js';
import { selfUpdateCliFor } from '../self-update/self-update-cli.js';
import { recoveryCommand } from '../self-update/self-update-plan.js';

export interface ProbeSupplyOptions {
  readonly seam?: Seam | undefined;
  readonly command?: string | undefined;
  readonly instance?: ProbeInstanceState | undefined;
}

export function createSupplyPort(options: ProbeSupplyOptions = {}): SupplyPort {
  const seam = options.seam;
  const instance = options.instance ?? createProbeInstanceState();
  return sharedSupplyPort({
    isolatedRoot,
    isolatedHome,
    pluginPackagePrefix: () => 'opencli-plugin-',
    pluginManifestFile: () => OPENCLI_MANIFEST_FILE,
    cliCatalogPath,
    vendorPluginsDir,
    installedPluginSites: async () => {
      const listed = await readPluginSites({
        seam,
        command: options.command ?? 'opencli',
        platform: hostOsOf(),
      });
      return listed.sites.map((site) => ({
        name: site.name,
        version: site.version,
        commands: listed.ok ? site.commands : site.declared,
      }));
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
    registryDeclarationOf,
    pluginInstallPlan,
    packageRouteOf,
    resolvePluginSource,
    latestVersion: instance.release.latestVersion,
    missingReleaseParts: instance.release.missingReleaseParts,
    probeRelease: instance.release.probeRelease,
    versionManifestOf: instance.release.versionManifestOf,
    libInstallCommand,
    libUninstallCommand,
    recoveryCommand: (input: { readonly profile: string; readonly version: string }) =>
      recoveryCommand({ profile: input.profile, pkg: PLUGIN_ID, version: input.version, cli: selfUpdateCliFor(input.profile) }),
    startSelfUpdate: (request, onError) => startSelfUpdate(request, onError, seam),
  });
}
