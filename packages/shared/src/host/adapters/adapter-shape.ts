import type { RuntimeCapabilities, RuntimeStatus, RuntimeTerms } from '../../contract/capabilities.js';
import type { AdapterSet } from './adapters.js';
import type { EnvSupplyPort, ModulePort } from './port-types.js';

export const ADAPTER_MEMBERS = [
  'data', 'libs', 'browserBridge', 'supply', 'profile', 'probe', 'runtime', 'plugins',
] as const;

export type AdapterMember = (typeof ADAPTER_MEMBERS)[number];

export function requiredAdapterMethodsOf(member: Exclude<AdapterMember, 'supply'>, version: number): readonly string[] {
  if (member === 'data') return version === 2 ? LEGACY_V2_DATA_METHODS : ADAPTER_METHODS.data;
  return ADAPTER_METHODS[member];
}

type FlatAdapterMember = Exclude<AdapterMember, 'supply'>;

export type AdapterPortOf<M extends AdapterMember> = Exclude<AdapterSet[M], undefined>;

type SupplyPortOf = AdapterPortOf<'supply'>;

type RequiredKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T];

export const LEGACY_V2_DATA_METHODS = ['read', 'request', 'requestMany', 'submit', 'plan', 'submitPlan'] as const;

export const ADAPTER_METHODS = {
  data: ['read', 'plan'],
  libs: ['load'],
  browserBridge: ['tools', 'run'],
  profile: ['dirOf', 'selfUpdateView'],
  probe: ['probeUnits', 'registerPreflight'],
  runtime: ['packageRoot', 'capabilities', 'commands', 'runners', 'health', 'seed'],
  plugins: ['declarationLookup', 'createUnits'],
} as const satisfies { readonly [M in FlatAdapterMember]: readonly (keyof AdapterPortOf<M>)[] };

export const SUPPLY_METHODS = {
  env: [
    'resolvePluginSource', 'libInstallCommand', 'libUninstallCommand', 'pluginInstallPlan', 'recoveryCommand',
    'latestVersion', 'missingReleaseParts', 'probeRelease', 'versionManifestOf', 'splitNpmSpec',
  ],
  modules: [
    'isolatedRoot', 'isolatedHome', 'beforeLibInstall', 'afterLibInstall', 'profileDirOf', 'installedRoster',
    'readBundleManager', 'createRegistryNotebook', 'registryDeclarationOf', 'pathDeclarationOf',
    'declarationRefusalOf', 'refusalReason', 'packageRouteOf', 'isNewerVersion', 'startSelfUpdate',
  ],
} as const satisfies {
  readonly env: readonly (keyof EnvSupplyPort)[];
  readonly modules: readonly (keyof ModulePort)[];
};

type ListedMethods<M extends FlatAdapterMember> = (typeof ADAPTER_METHODS)[M][number];

type MissingMethods<M extends FlatAdapterMember> = Exclude<RequiredKeys<AdapterPortOf<M>>, ListedMethods<M>>;

type AllMethodsCovered = { [M in FlatAdapterMember]: MissingMethods<M> extends never ? true : false }[FlatAdapterMember];

const ADAPTER_METHODS_COVERED: AllMethodsCovered extends true ? true : false = true;
void ADAPTER_METHODS_COVERED;

type SupplyListed<M extends keyof typeof SUPPLY_METHODS> = (typeof SUPPLY_METHODS)[M][number];
type SupplyMissing<M extends keyof typeof SUPPLY_METHODS> = Exclude<
  RequiredKeys<M extends 'env' ? EnvSupplyPort : ModulePort>,
  SupplyListed<M>
>;
type SupplyMethodsCovered = {
  [M in keyof typeof SUPPLY_METHODS]: SupplyMissing<M> extends never ? true : false;
}[keyof typeof SUPPLY_METHODS];

const SUPPLY_METHODS_COVERED: SupplyMethodsCovered extends true ? true : false = true;
void SUPPLY_METHODS_COVERED;

type SupplyNestedKeys = RequiredKeys<SupplyPortOf>;

type SupplyNestedExact = [
  Exclude<SupplyNestedKeys, keyof typeof SUPPLY_METHODS>,
  Exclude<keyof typeof SUPPLY_METHODS, SupplyNestedKeys>,
] extends [never, never] ? true : false;

const SUPPLY_NESTED_EXACT: SupplyNestedExact extends true ? true : false = true;
void SUPPLY_NESTED_EXACT;

type AdapterPortKeys = Exclude<keyof AdapterSet, 'apiVersion' | 'id' | 'version'>;

type MembersExact = [
  Exclude<AdapterPortKeys, AdapterMember>,
  Exclude<AdapterMember, AdapterPortKeys>,
] extends [never, never] ? true : false;

const ADAPTER_MEMBERS_COVERED: MembersExact extends true ? true : false = true;
void ADAPTER_MEMBERS_COVERED;

export const REQUIRED_ADAPTER_MEMBERS = [
  'data', 'supply', 'runtime',
] as const satisfies readonly AdapterMember[];

type RequiredPortMembers = Exclude<RequiredKeys<AdapterSet>, 'apiVersion' | 'id' | 'version'>;

type RequiredMembersExact = [
  Exclude<RequiredPortMembers, (typeof REQUIRED_ADAPTER_MEMBERS)[number]>,
  Exclude<(typeof REQUIRED_ADAPTER_MEMBERS)[number], RequiredPortMembers>,
] extends [never, never] ? true : false;

const REQUIRED_MEMBERS_EXACT: RequiredMembersExact extends true ? true : false = true;
void REQUIRED_MEMBERS_EXACT;

export const ADAPTER_IDENTITY_TEXT_FIELDS = ['id', 'version'] as const satisfies readonly (keyof AdapterSet)[];

export const ADAPTER_CAPABILITY_KEYS = [
  'console', 'pluginMarket', 'browserBridge',
] as const satisfies readonly (keyof RuntimeCapabilities)[];

export const PROFILE_TERM_KEYS = [
  'plugin', 'pluginOf', 'pluginThing', 'pluginArea',
] as const satisfies readonly (keyof RuntimeTerms)[];

export const RUNTIME_STATUS_SOURCES = ['env', 'isolated', 'path'] as const satisfies readonly RuntimeStatus['source'][];

type MissingCapability = Exclude<keyof RuntimeCapabilities, (typeof ADAPTER_CAPABILITY_KEYS)[number]>;
type MissingProfileTerm = Exclude<keyof RuntimeTerms, (typeof PROFILE_TERM_KEYS)[number]>;
type MissingStatusSource = Exclude<RuntimeStatus['source'], (typeof RUNTIME_STATUS_SOURCES)[number]>;
type ListedKeysMissing = MissingCapability | MissingProfileTerm | MissingStatusSource;

const LISTED_KEYS_COVERED: ListedKeysMissing extends never ? true : false = true;
void LISTED_KEYS_COVERED;

type OptionalModuleKeys = { [K in keyof ModulePort]-?: undefined extends ModulePort[K] ? K : never }[keyof ModulePort];

type ModuleTextMethods = {
  [K in OptionalModuleKeys]-?: NonNullable<ModulePort[K]> extends () => string ? K : never;
}[OptionalModuleKeys];

export const MODULE_TEXT_METHODS = [
  'runtimeInstallCommand', 'cliCatalogPath', 'vendorPluginsDir', 'pluginPackagePrefix', 'pluginManifestFile',
] as const satisfies readonly OptionalModuleKeys[];

export const CLI_DIR_METHODS = [
  'cliCatalogPath', 'vendorPluginsDir', 'runtimeInstallCommand',
] as const satisfies readonly (typeof MODULE_TEXT_METHODS)[number][];

type MissingModuleTextMethod = Exclude<ModuleTextMethods, (typeof MODULE_TEXT_METHODS)[number]>;

const MODULE_TEXT_METHODS_COVERED: MissingModuleTextMethod extends never ? true : false = true;
void MODULE_TEXT_METHODS_COVERED;

type MethodTableShape = { readonly [M in FlatAdapterMember]: readonly string[] };

export type AdapterMethodTableValid<T extends MethodTableShape> = {
  readonly [M in FlatAdapterMember]: RequiredKeys<AdapterPortOf<M>> extends T[M][number] ? true : false;
}[FlatAdapterMember] extends true ? true : false;

type SupplyMethodTableShape = { readonly env: readonly string[]; readonly modules: readonly string[] };

export type SupplyMethodTableValid<T extends SupplyMethodTableShape> = {
  readonly env: RequiredKeys<EnvSupplyPort> extends T['env'][number] ? true : false;
  readonly modules: RequiredKeys<ModulePort> extends T['modules'][number] ? true : false;
} extends { readonly env: true; readonly modules: true } ? true : false;

function methodsOf<const M extends keyof typeof ADAPTER_METHODS>(member: M) {
  return ADAPTER_METHODS[member].map((method) => [member, method] as const);
}

export const CORE_METHODS = [
  ...methodsOf('data'),
  ...SUPPLY_METHODS.env.map((method) => ['supply.env', method] as const),
  ...SUPPLY_METHODS.modules.map((method) => ['supply.modules', method] as const),
  ...methodsOf('runtime'),
] as const;
