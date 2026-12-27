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
import type { SupplyPort } from './port-types.js';

const NO_PLUGINS = { ok: false, problem: 'not-declared' } as const;

export type SupplyPortOverrides = Partial<Omit<SupplyPort, 'env' | 'modules'>> & {
  readonly isolatedRoot: SupplyPort['isolatedRoot'];
  readonly isolatedHome: SupplyPort['isolatedHome'];
};

export function createSupplyPort(overrides: SupplyPortOverrides): SupplyPort {
  const release = createReleaseProbe();
  const registry = createRegistryLookup();
  const port = {
    resolvePluginSource: () => NO_PLUGINS,
    libInstallCommand: () => '',
    libUninstallCommand: () => '',
    pluginInstallPlan: () => NO_PLUGINS,
    recoveryCommand: (options: { readonly profile: string; readonly version: string }) =>
      `dsh plugin --profile ${options.profile} add ${PLUGIN_ID}@${options.version}`,
    latestVersion: release.latestVersion,
    missingReleaseParts: release.missingReleaseParts,
    probeRelease: release.probeRelease,
    versionManifestOf: release.versionManifestOf,
    splitNpmSpec,
    beforeLibInstall: () => undefined,
    afterLibInstall: () => undefined,
    profileDirOf,
    profileModules,
    readInstalledModule,
    readProfilePackage,
    readBundleManager,
    createRegistryNotebook,
    declarationGaps,
    moduleDeclarationOf,
    registryDeclarationOf: registry.registryDeclarationOf,
    pathDeclarationOf,
    declarationRefusalOf,
    refusalReason,
    packageRouteOf: async () => undefined,
    isNewerVersion,
    startSelfUpdate: (request: { readonly dshHome: string }) => ({
      started: false,
      paths: {
        dir: `${request.dshHome}/self-update`,
        planFile: '',
        marker: '',
        log: '',
        versionsDir: '',
      },
      forward: '',
    }),
    ...overrides,
  };
  return { ...port, env: port, modules: port };
}
