import type {
  DataReader,
  DataRequest,
  DataResult,
  PlanResults,
  RecipeCalls,
  RecipeResults,
  RequestRecipe,
} from '../contract/readers/data.js';
import type { AdapterSet } from '../host/adapters/adapters.js';
import type { EnvSupplyPort, ModulePort, ProbePort, ProfilePort, RuntimePort, SupplyPort } from '../host/adapters/port-types.js';
import type { HostActions } from '../host/adapters/port-types.js';
import type { PluginSurface } from '../host/adapters/port-types.js';
import { ADAPTER_SET_API_VERSION } from '../host/adapters/adapters.js';
import { readBundleManager } from '../host/profile/bundle-manager.js';
import {
  declarationGaps,
  moduleDeclarationOf,
  profileDirOf,
  profileModules,
  readInstalledModule,
  readProfilePackage,
} from '../host/supply/install/installed-module.js';
import { isNewerVersion } from '../host/runtime/version/version.js';
import { refusalReason } from '../host/data/spec.js';
import type { PluginSourceOptions, ResolvedPluginSource } from '../contract/plugin-source.js';
import { quoteShellArg } from '../host/platform/ops/shell-text.js';
import { PLUGIN_ID } from '../config/constants.js';
import { declarationRefusalOf, pathDeclarationOf } from '../host/unit/face/local-declaration.js';
import { createRegistryLookup } from '../host/supply/npm/registry-declaration.js';
import { createPackageRouter } from '../host/supply/install/package-route.js';
import { createReleaseProbe } from '../host/supply/release/release-probe.js';
import { confirmEachStep } from './data.js';

export const FAKE_ADAPTER_MARKER = { adapterSet: 'fake' } as const;

function result<T>(): DataResult<T> {
  return { ok: true, data: FAKE_ADAPTER_MARKER as unknown as T };
}

const data: DataReader = {
  async read<T = unknown>(_request: DataRequest): Promise<DataResult<T>> {
    return result<T>();
  },
  async request<T = unknown>(_recipe: RequestRecipe): Promise<DataResult<T>> {
    return result<T>();
  },
  async requestMany<T = unknown>(_recipe: RequestRecipe, _calls: RecipeCalls): Promise<RecipeResults<T>> {
    return {};
  },
  async submit<T = unknown>(_recipe: RequestRecipe): Promise<DataResult<T>> {
    return result<T>();
  },
  async plan(): Promise<PlanResults> {
    return {};
  },
  submitPlan(request, options): Promise<PlanResults> {
    return confirmEachStep(request, options.confirm, () => FAKE_ADAPTER_MARKER);
  },
};

function legacyPluginPlan(
  options: PluginSourceOptions | undefined,
  verb: 'update' | 'uninstall',
): ResolvedPluginSource {
  const plugin = options?.plugin?.trim() ?? '';
  if (plugin === '') return { ok: false, problem: 'malformed' };
  const line = `${quoteShellArg(options?.command ?? 'opencli')} plugin ${verb} ${quoteShellArg(plugin)}`;
  return { ok: true, steps: [{ kind: 'run', line }], line };
}

export const EMPTY_ENV_SUPPLY: EnvSupplyPort = {
  resolvePluginSource: (source, _env, options) => {
    if (source === undefined && options?.mode === 'remove') return legacyPluginPlan(options, 'uninstall');
    if (source === undefined && options?.mode === 'update') return legacyPluginPlan(options, 'update');
    return { ok: false, problem: 'not-declared' };
  },
  libInstallCommand: () => '',
  libUninstallCommand: () => '',
  pluginInstallPlan: () => ({ ok: false, problem: 'not-declared' }),
  recoveryCommand: () => '',
  latestVersion: async () => undefined,
  missingReleaseParts: async () => ({ missing: [], unconfirmed: [] }),
  probeRelease: async () => undefined,
  versionManifestOf: async () => undefined,
  splitNpmSpec: () => undefined,
};

const supply: EnvSupplyPort = {
  ...EMPTY_ENV_SUPPLY,
  recoveryCommand: ({ profile, version }) => `dsh plugin --profile ${profile} add ${PLUGIN_ID}@${version}`,
};

const modules: ModulePort = {
  isolatedRoot: () => '/tmp/dsh-workbench-fake',
  isolatedHome: () => '/tmp/dsh-workbench-fake/home',
  pluginPackagePrefix: () => 'fake-plugin-',
  pluginManifestFile: () => 'fake-plugin.json',
  cliCatalogPath: () => '/tmp/dsh-workbench-fake/catalog.json',
  vendorPluginsDir: () => '/tmp/dsh-workbench-fake/plugins',
  runtimeInstallCommand: () => 'npm i -g fake-runtime',
  beforeLibInstall: () => undefined,
  afterLibInstall: () => undefined,
  profileDirOf: (ctx) => profileDirOf(ctx),
  profileModules,
  readInstalledModule,
  readProfilePackage,
  readBundleManager,
  createRegistryNotebook: () => ({}) as never,
  declarationGaps,
  moduleDeclarationOf,
  registryDeclarationOf: async () => undefined,
  pathDeclarationOf,
  declarationRefusalOf,
  refusalReason,
  packageRouteOf: async () => undefined,
  isNewerVersion,
  startSelfUpdate: () => ({}) as never,
};

export const EMPTY_PROFILE_PORT: ProfilePort = {
  dirOf: () => null,
  dshPlugins: () => () => ({ ok: true, plugins: [] }),
  selfUpdateView: () => undefined,
};

export const EMPTY_PROBE_PORT: ProbePort = {
  probeUnits: async () => [],
  registerPreflight: () => undefined,
  declaredPluginCommands: () => new Map(),
};

const profile = EMPTY_PROFILE_PORT;

const probe = EMPTY_PROBE_PORT;

const runtimePreset = (capabilities: RuntimePort['capabilities'] extends never ? never : ReturnType<RuntimePort['capabilities']>): RuntimePort => ({
  packageRoot: () => '/tmp/dsh-workbench-fake',
  capabilities: () => capabilities,
  profile: () => ({
    label: 'fake',
    terms: {
      plugin: { zh: '插件', en: 'plugin' },
      pluginOf: { zh: '的插件', en: 'a plugin of' },
      pluginThing: { zh: '插件', en: 'a plugin' },
      pluginArea: { zh: '插件区', en: 'the plugin area' },
    },
    installHint: { zh: '无', en: 'nothing to install' },
    diagnose: {},
  }),
  commandSurface: () => ({
    name: 'fake',
    pluginPrefix: 'fake-plugin-',
    invoke: (site: string, command?: string) => (command === undefined ? `fake ${site}` : `fake ${site} ${command}`),
    help: (site: string) => `fake ${site} --help`,
    browser: (verb: readonly string[]) => `fake browser ${verb.join(' ')}`,
  }),
  commands: () => ({}),
  runners: () => ({}),
  health: () => ({}),
  seed: () => undefined,
});

const plugins: PluginSurface = {
  declarationLookup: () => () => undefined,
  createUnits: () => ({
    refresh: async () => ({ units: [] }),
    touch: () => undefined,
    report: () => ({ units: [] }),
    dispose: () => undefined,
  }),
};

const actions: HostActions = {
  configSyncHandler: () => (async () => ({ ok: true })) as never,
  profileCreateHandler: () => (async () => ({ ok: true })) as never,
  configSyncAction: () => ({}) as never,
  profileCreateAction: () => ({}) as never,
};

export function fakeAdapterSet(overrides: Partial<AdapterSet> = {}): AdapterSet {
  const release = createReleaseProbe();
  const registry = createRegistryLookup();
  const router = createPackageRouter({ manifestFile: 'fake-plugin.json', dshLookup: registry.registryDshOf });
  const withRelease: EnvSupplyPort = {
    ...supply,
    latestVersion: release.latestVersion,
    missingReleaseParts: release.missingReleaseParts,
    probeRelease: release.probeRelease,
    versionManifestOf: release.versionManifestOf,
  };
  return {
    apiVersion: ADAPTER_SET_API_VERSION,
    id: 'fake-adapter-set',
    version: '0.0.0',
    data,
    supply: {
      ...withRelease,
      ...modules,
      env: withRelease,
      modules,
      registryDeclarationOf: registry.registryDeclarationOf,
      packageRouteOf: router.packageRouteOf,
    } as SupplyPort,
    modules,
    profile,
    probe,
    runtime: runtimePreset({
      console: false,
      pluginMarket: false,
      browserBridge: false,
    }),
    plugins,
    actions,
    ...overrides,
  };
}
