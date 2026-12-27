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
import type { EnvSupplyPort, ProbePort, ProfilePort, RuntimePort } from '../host/adapters/port-types.js';
import type { HostActions } from '../host/adapters/port-types.js';
import type { PluginSurface } from '../host/adapters/port-types.js';
import type { SupplyPort } from '../host/adapters/port-types.js';
import { ADAPTER_SET_API_VERSION } from '../host/adapters/adapters.js';
import type { PluginSourceOptions, ResolvedPluginSource } from '../contract/plugin-source.js';
import { quoteShellArg } from '../host/platform/ops/shell-text.js';
import { createRegistryLookup } from '../host/supply/npm/registry-declaration.js';
import { createPackageRouter } from '../host/supply/install/package-route.js';
import { createPluginSurface, createProbePort, createProfilePort } from '../host/adapters/adapter-defaults.js';
import { createSupplyPort } from '../host/adapters/supply-port-default.js';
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

const supplyOverrides = {
  isolatedRoot: () => '/tmp/dsh-workbench-fake',
  isolatedHome: () => '/tmp/dsh-workbench-fake/home',
  pluginPackagePrefix: () => 'fake-plugin-',
  pluginManifestFile: () => 'fake-plugin.json',
  cliCatalogPath: () => '/tmp/dsh-workbench-fake/catalog.json',
  vendorPluginsDir: () => '/tmp/dsh-workbench-fake/plugins',
  runtimeInstallCommand: () => 'npm i -g fake-runtime',
};

export const EMPTY_PROFILE_PORT: ProfilePort = createProfilePort({
  dirOf: () => null,
  dshPlugins: () => () => ({ ok: true, plugins: [] }),
});

export const EMPTY_PROBE_PORT: ProbePort = createProbePort();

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

const plugins: PluginSurface = createPluginSurface();

const actions: HostActions = {
  configSyncHandler: () => (async () => ({ ok: true })) as never,
  profileCreateHandler: () => (async () => ({ ok: true })) as never,
  configSyncAction: () => ({}) as never,
  profileCreateAction: () => ({}) as never,
};

export function fakeAdapterSet(overrides: Partial<AdapterSet> = {}): AdapterSet {
  const registry = createRegistryLookup();
  const router = createPackageRouter({ manifestFile: 'fake-plugin.json', dshLookup: registry.registryDshOf });
  const fakeSupply = createSupplyPort({
    ...supplyOverrides,
    resolvePluginSource: EMPTY_ENV_SUPPLY.resolvePluginSource,
    splitNpmSpec: EMPTY_ENV_SUPPLY.splitNpmSpec,
    registryDeclarationOf: registry.registryDeclarationOf,
    packageRouteOf: router.packageRouteOf,
    createRegistryNotebook: () => ({}) as never,
    startSelfUpdate: () => ({}) as never,
  });
  return {
    apiVersion: ADAPTER_SET_API_VERSION,
    id: 'fake-adapter-set',
    version: '0.0.0',
    data,
    supply: fakeSupply.env,
    modules: fakeSupply.modules,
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

export function fakeSupplyPort(): SupplyPort {
  const set = fakeAdapterSet();
  return { env: set.supply, modules: set.modules };
}
