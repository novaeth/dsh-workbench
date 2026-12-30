import { join } from 'node:path';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { createReleaseProbe, rosterOf } from '@dsh-workbench/shared/host-internal/supply';

export function fsSupply(options: {
  readonly root: () => string;
  readonly profile: () => string;
  readonly catalog: () => string | undefined;
  readonly plugins: () => string | undefined;
  readonly cliDirs?: boolean | undefined;
}): SupplyPort {
  const release = createReleaseProbe();
  const profileDirOf = (): string => options.profile();
  const port = {
    libUninstallCommand: (options: { need: { name: string } }) => `npm uninstall ${options.need.name}`,
    pluginPackagePrefix: () => 'opencli-plugin-',
    pluginManifestFile: () => 'opencli-plugin.json',
    isolatedRoot: () => join(options.root(), 'workbench', 'opencli'),
    isolatedHome: () => join(options.root(), 'workbench', 'opencli', 'home'),
    ...(options.cliDirs === false
      ? {}
      : {
          cliCatalogPath: () => options.catalog() ?? join(options.root(), 'workbench', 'opencli', 'catalog.json'),
          vendorPluginsDir: () => options.plugins() ?? join(options.root(), 'workbench', 'opencli', 'plugins'),
          runtimeInstallCommand: () => 'npm i -g opencli',
        }),
    beforeLibInstall: () => undefined,
    afterLibInstall: () => undefined,
    profileDirOf,
    installedRoster: rosterOf,
    readBundleManager: () => undefined,
    createRegistryNotebook: () => ({}) as never,
    registryDeclarationOf: async () => undefined,
    pathDeclarationOf: () => undefined,
    declarationRefusalOf: () => [],
    refusalReason: () => '',
    packageRouteOf: async () => undefined,
    isNewerVersion: () => false,
    startSelfUpdate: () => ({}) as never,
    resolvePluginSource: (
      source: unknown,
      _env: unknown,
      planOptions?: { readonly command?: string; readonly plugin?: string; readonly mode?: string },
    ) => {
      const removePlan = planOptions?.mode === 'remove';
      if (!removePlan && (source !== undefined || planOptions?.mode !== 'update')) {
        return { ok: false, problem: 'not-declared' } as never;
      }
      const plugin = planOptions.plugin?.trim() ?? '';
      if (plugin === '') return { ok: false, problem: 'malformed' } as never;
      const verb = planOptions.mode === 'remove' ? 'uninstall' : 'update';
      const line = `${quoteShellArg(planOptions.command ?? 'opencli')} plugin ${verb} ${quoteShellArg(plugin)}`;
      return { ok: true, steps: [{ kind: 'run', line }], line } as never;
    },
    libInstallCommand: () => '',
    latestVersion: release.latestVersion,
    missingReleaseParts: release.missingReleaseParts,
    probeRelease: release.probeRelease,
    versionManifestOf: release.versionManifestOf,
    pluginInstallPlan: (plan: { spec: string; command: string }): unknown => ({
      ok: true,
      steps: [
        { kind: 'run', line: `npm i --prefix '${join(options.root(), 'workbench', 'opencli', 'plugins-npm')}' '${plan.spec}'` },
        { kind: 'run', line: `'${plan.command}' plugin install '${plan.spec}'` },
      ],
    }),
    splitNpmSpec: () => undefined,
    recoveryCommand: (options: { readonly profile: string; readonly version: string }) =>
      `dsh plugin --profile ${options.profile} add @dsh-workbench/core@${options.version}`,
  };
  return { env: port, modules: port } as unknown as SupplyPort;
}
