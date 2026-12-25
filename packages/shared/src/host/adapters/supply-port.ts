import type { DshHostContext } from '../../api/dsh.js';
import { adaptersOf } from './adapters.js';
import type { ModulePort, SupplyPort } from './port-types.js';
export type { SupplyPort } from './port-types.js';

const OPTIONAL_MODULE_METHODS = [
  'pluginPackagePrefix',
  'pluginManifestFile',
  'pluginRuntimeField',
  'cliCatalogPath',
  'vendorPluginsDir',
  'installedPluginSites',
  'runtimeInstallCommand',
] as const;

function optionalModuleMethods(modules: ModulePort): Partial<SupplyPort> {
  const out: Record<string, unknown> = {};
  for (const key of OPTIONAL_MODULE_METHODS) {
    const method = modules[key];
    if (typeof method === 'function') out[key] = method.bind(modules);
  }
  return out as Partial<SupplyPort>;
}

export function supplyPortOf(ctx: DshHostContext): SupplyPort {
  const set = adaptersOf(ctx);
  const env = set.supply;
  const modules = set.modules;
  return {
    env,
    modules,
    resolvePluginSource: (source, environment, options) => env.resolvePluginSource(source, environment, options),
    libInstallCommand: (options) => env.libInstallCommand(options),
    libUninstallCommand: (options) => env.libUninstallCommand(options),
    pluginInstallPlan: (options) => env.pluginInstallPlan(options),
    recoveryCommand: (options) => env.recoveryCommand(options),
    latestVersion: (options) => env.latestVersion(options),
    missingReleaseParts: (options) => env.missingReleaseParts(options),
    probeRelease: (options) => env.probeRelease(options),
    versionManifestOf: (options) => env.versionManifestOf(options),
    splitNpmSpec: (spec) => env.splitNpmSpec(spec),
    isolatedRoot: () => modules.isolatedRoot(),
    isolatedHome: () => modules.isolatedHome(),
    ...optionalModuleMethods(modules),
    buildPolicyDirs: () => modules.buildPolicyDirs?.() ?? [],
    beforeLibInstall: () => modules.beforeLibInstall(),
    afterLibInstall: () => modules.afterLibInstall(),
    profileDirOf: (context) => modules.profileDirOf(context),
    profileModules: (dir) => modules.profileModules(dir),
    readInstalledModule: (dir, pkg) => modules.readInstalledModule(dir, pkg),
    readProfilePackage: (dir, pkg) => modules.readProfilePackage(dir, pkg),
    readBundleManager: (context) => modules.readBundleManager(context),
    createRegistryNotebook: (dir) => modules.createRegistryNotebook(dir),
    declarationGaps: (dir) => modules.declarationGaps(dir),
    ...(modules.unreadableModules === undefined
      ? {}
      : { unreadableModules: (dir) => modules.unreadableModules?.(dir) ?? [] }),
    moduleDeclarationOf: (dir, pkg) => modules.moduleDeclarationOf(dir, pkg),
    registryDeclarationOf: (options) => modules.registryDeclarationOf(options),
    pathDeclarationOf: (spec) => modules.pathDeclarationOf(spec),
    declarationRefusalOf: (name, raw) => modules.declarationRefusalOf(name, raw),
    refusalReason: () => modules.refusalReason(),
    packageRouteOf: (options) => modules.packageRouteOf(options),
    isNewerVersion: (left, right) => modules.isNewerVersion(left, right),
    startSelfUpdate: (request, onError) => modules.startSelfUpdate(request, onError),
  };
}

export function requireSupply(): SupplyPort {
  throw new Error('workbenchSupply 未提供');
}
