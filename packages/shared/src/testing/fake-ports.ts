import type { RuntimeCapabilities, RuntimeProfile, RuntimeText } from '../contract/capabilities.js';
import type { PluginSourceOptions, ResolvedPluginSource } from '../contract/plugin-source.js';
import type { AdapterSet } from '../host/adapters/adapters.js';
import type {
  EnvSupplyPort,
  ModulePort,
  PluginSurface,
  ProbePort,
  ProfilePort,
  RuntimePort,
  SupplyPort,
} from '../host/adapters/port-types.js';
import { quoteShellArg } from '../host/platform/ops/shell-text.js';
import { createRegistryLookup } from '../host/supply/npm/registry-declaration.js';
import { createPackageRouter } from '../host/supply/install/package-route.js';
import { refusalReason, splitNpmSpec } from '../host/data/spec.js';
import { readBundleManager as readBundleManagerPort } from '../host/profile/bundle-manager.js';
import { isNewerVersion } from '../host/runtime/version/version.js';
import { createReleaseProbe } from '../host/supply/release/release-probe.js';
import { profileDirOf, rosterOf } from '../host/supply/install/installed-module.js';
import { declarationRefusalOf, pathDeclarationOf } from '../host/unit/face/local-declaration.js';
import { PLUGIN_ID } from '../config/constants.js';
import { createMarkerDataReader } from './data.js';

export const FAKE_ADAPTER_MARKER = { adapterSet: 'fake' } as const;

function legacyPluginPlan(
  options: PluginSourceOptions | undefined,
  verb: 'update' | 'uninstall',
): ResolvedPluginSource {
  const plugin = options?.plugin?.trim() ?? '';
  if (plugin === '') return { ok: false, problem: 'malformed' };
  const line = `${quoteShellArg(options?.command ?? 'fake-runtime')} plugin ${verb} ${quoteShellArg(plugin)}`;
  return { ok: true, steps: [{ kind: 'run', line }], line };
}

export const EMPTY_ENV_SUPPLY: EnvSupplyPort = {
  resolvePluginSource: (source, _env, options) => {
    if (options?.mode === 'remove') return legacyPluginPlan(options, 'uninstall');
    if (source === undefined && options?.mode === 'update') return legacyPluginPlan(options, 'update');
    return { ok: false, problem: 'not-declared' };
  },
  libInstallCommand: () => '',
  libUninstallCommand: () => '',
  pluginInstallPlan: () => ({ ok: false, problem: 'not-declared' }),
  recoveryCommand: () => '',
  latestVersion: async () => undefined,
  missingReleaseParts: async () => ({ packages: [], missing: [], unconfirmed: [] }),
  probeRelease: async () => undefined,
  versionManifestOf: async () => undefined,
  splitNpmSpec: () => undefined,
};

export const EMPTY_PROFILE_PORT: ProfilePort = {
  dirOf: () => null,
  selfUpdateView: () => undefined,
};

export const EMPTY_PROBE_PORT: ProbePort = {
  probeUnits: async () => [],
  registerPreflight: () => undefined,
};

export const EMPTY_PLUGIN_SURFACE: PluginSurface = {
  declarationLookup: () => () => undefined,
  declaredPluginCommands: () => new Map(),
  createUnits: () => ({
    refresh: async () => ({ units: [] }),
    touch: () => undefined,
    report: () => ({ units: [] }),
    dispose: () => undefined,
  }),
};

const SUPPLY_OVERRIDES = {
  isolatedRoot: () => '/tmp/dsh-workbench-fake',
  isolatedHome: () => '/tmp/dsh-workbench-fake/home',
  pluginPackagePrefix: () => 'fake-plugin-',
  pluginManifestFile: () => 'fake-plugin.json',
  cliCatalogPath: () => '/tmp/dsh-workbench-fake/catalog.json',
  vendorPluginsDir: () => '/tmp/dsh-workbench-fake/plugins',
  runtimeInstallCommand: () => 'npm i -g fake-runtime',
};

export function fakeSupplyPorts(): SupplyPort {
  const registry = createRegistryLookup();
  const router = createPackageRouter({ manifestFile: 'fake-plugin.json', dshLookup: registry.registryDshOf });
  const release = createReleaseProbe();
  const env: EnvSupplyPort = {
    resolvePluginSource: EMPTY_ENV_SUPPLY.resolvePluginSource,
    libInstallCommand: EMPTY_ENV_SUPPLY.libInstallCommand,
    libUninstallCommand: EMPTY_ENV_SUPPLY.libUninstallCommand,
    pluginInstallPlan: EMPTY_ENV_SUPPLY.pluginInstallPlan,
    recoveryCommand: (options) => `dsh plugin --profile ${options.profile} add ${PLUGIN_ID}@${options.version}`,
    latestVersion: release.latestVersion,
    missingReleaseParts: release.missingReleaseParts,
    probeRelease: release.probeRelease,
    versionManifestOf: release.versionManifestOf,
    splitNpmSpec: EMPTY_ENV_SUPPLY.splitNpmSpec ?? splitNpmSpec,
  };
  const modules: ModulePort = {
    ...SUPPLY_OVERRIDES,
    beforeLibInstall: () => undefined,
    afterLibInstall: () => undefined,
    profileDirOf,
    installedRoster: rosterOf,
    readBundleManager: readBundleManagerPort,
    createRegistryNotebook: () => ({}) as never,
    registryDeclarationOf: registry.registryDeclarationOf,
    pathDeclarationOf,
    declarationRefusalOf,
    refusalReason,
    packageRouteOf: router.packageRouteOf,
    isNewerVersion,
    startSelfUpdate: () => ({}) as never,
  };
  return { env, modules };
}

function runtimeTextOf(zh: string, en: string): RuntimeText {
  return { zh, en };
}

const FAKE_RUNTIME_PROFILE: RuntimeProfile = {
  label: 'fake',
  terms: {
    plugin: runtimeTextOf('插件', 'plugin'),
    pluginOf: runtimeTextOf('的插件', 'a plugin of'),
    pluginThing: runtimeTextOf('插件', 'a plugin'),
    pluginArea: runtimeTextOf('插件区', 'the plugin area'),
  },
  installHint: runtimeTextOf('无', 'nothing to install'),
  diagnose: {},
};

export function fakeRuntimePort(
  capabilities: RuntimeCapabilities = { console: true, pluginMarket: true, browserBridge: false },
): RuntimePort {
  return {
    packageRoot: () => '/tmp/dsh-workbench-fake',
    capabilities: () => capabilities,
    profile: () => FAKE_RUNTIME_PROFILE,
    commandSurface: () => ({
      name: 'fake',
      pluginPrefix: 'fake-plugin-',
      invoke: (site: string, command?: string) => (command === undefined ? `fake ${site}` : `fake ${site} ${command}`),
      help: (site: string) => `fake ${site} --help`,
    }),
    commands: () => ({}),
    runners: () => ({}),
    health: () => ({}),
    seed: () => undefined,
  };
}

export function fakeAdapterPorts(): Pick<
  AdapterSet,
  'data' | 'supply' | 'runtime' | 'profile' | 'probe' | 'plugins'
> {
  return {
    data: createMarkerDataReader(FAKE_ADAPTER_MARKER),
    supply: fakeSupplyPorts(),
    profile: EMPTY_PROFILE_PORT,
    probe: EMPTY_PROBE_PORT,
    runtime: fakeRuntimePort(),
    plugins: EMPTY_PLUGIN_SURFACE,
  };
}

type FakePortOverride<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? Partial<T>
    : T;

type FakeSupplyOverride = Omit<Partial<SupplyPort>, 'env' | 'modules'> & {
  readonly env?: FakePortOverride<EnvSupplyPort> | undefined;
  readonly modules?: FakePortOverride<ModulePort> | undefined;
};

export type FakeAdapterSetOverrides = {
  readonly [K in keyof AdapterSet]?: K extends 'supply' ? FakeSupplyOverride : FakePortOverride<AdapterSet[K]>;
};

function plainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function mergeFakeOverrides<T extends object>(
  base: T,
  overrides: { readonly [K in keyof T]?: unknown } = {},
  replaceIf?: (key: string, value: unknown) => boolean,
): T {
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    const current = out[key];
    const replace = replaceIf?.(key, value) ?? false;
    if (key === 'supply' && !replace && plainRecord(current) && plainRecord(value)) {
      const merged = { ...current, ...value };
      for (const side of ['env', 'modules'] as const) {
        const baseSide = current[side];
        const nextSide = value[side];
        if (plainRecord(baseSide) && plainRecord(nextSide)) merged[side] = { ...baseSide, ...nextSide };
      }
      out[key] = merged;
      continue;
    }
    out[key] = !replace && plainRecord(current) && plainRecord(value) ? { ...current, ...value } : value;
  }
  return out as T;
}
