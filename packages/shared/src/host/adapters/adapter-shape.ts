import type { RuntimeCapabilities, RuntimeStatus, RuntimeTerms } from '../../contract/capabilities.js';
import type { AdapterSet } from './adapters.js';
import type { ModulePort } from './port-types.js';

export const ADAPTER_MEMBERS = [
  'data', 'libs', 'git', 'commands', 'browserBridge', 'supply', 'profile', 'probe',
  'modules', 'runtime', 'plugins', 'actions',
] as const;

export type AdapterMember = (typeof ADAPTER_MEMBERS)[number];

export type AdapterPortOf<M extends AdapterMember> = Exclude<AdapterSet[M], undefined>;

export const ADAPTER_METHODS = {
  data: ['read', 'request', 'requestMany', 'submit', 'plan', 'submitPlan'],
  libs: ['load'],
  git: ['origin', 'branch', 'head'],
  commands: ['run'],
  browserBridge: ['tools', 'run'],
  supply: [
    'resolvePluginSource', 'libInstallCommand', 'libUninstallCommand', 'pluginInstallPlan', 'recoveryCommand',
    'latestVersion', 'missingReleaseParts', 'probeRelease', 'versionManifestOf', 'splitNpmSpec',
  ],
  profile: ['dirOf', 'selfUpdateView'],
  probe: ['probeUnits', 'registerPreflight'],
  modules: [
    'isolatedRoot', 'isolatedHome', 'beforeLibInstall', 'afterLibInstall', 'profileDirOf', 'installedRoster',
    'readBundleManager', 'createRegistryNotebook', 'registryDeclarationOf', 'pathDeclarationOf',
    'declarationRefusalOf', 'refusalReason', 'packageRouteOf', 'isNewerVersion', 'startSelfUpdate',
  ],
  runtime: ['packageRoot', 'capabilities', 'commands', 'runners', 'health', 'seed'],
  plugins: ['declarationLookup', 'createUnits'],
  actions: ['configSyncHandler', 'profileCreateHandler', 'configSyncAction', 'profileCreateAction'],
} as const satisfies { readonly [M in AdapterMember]: readonly (keyof AdapterPortOf<M>)[] };

type RequiredKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T];

type ListedMethods<M extends AdapterMember> = (typeof ADAPTER_METHODS)[M][number];

type MissingMethods<M extends AdapterMember> = Exclude<RequiredKeys<AdapterPortOf<M>>, ListedMethods<M>>;

type AllMethodsCovered = { [M in AdapterMember]: MissingMethods<M> extends never ? true : false }[AdapterMember];

const ADAPTER_METHODS_COVERED: AllMethodsCovered extends true ? true : false = true;
void ADAPTER_METHODS_COVERED;

type AdapterPortKeys = Exclude<keyof AdapterSet, 'apiVersion' | 'id' | 'version'>;

type MembersExact = [
  Exclude<AdapterPortKeys, AdapterMember>,
  Exclude<AdapterMember, AdapterPortKeys>,
] extends [never, never] ? true : false;

const ADAPTER_MEMBERS_COVERED: MembersExact extends true ? true : false = true;
void ADAPTER_MEMBERS_COVERED;

export const REQUIRED_ADAPTER_MEMBERS = [
  'data', 'supply', 'profile', 'probe', 'modules', 'runtime', 'plugins', 'actions',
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

type MethodTableShape = { readonly [M in AdapterMember]: readonly string[] };

export type AdapterMethodTableValid<T extends MethodTableShape> = {
  readonly [M in AdapterMember]: RequiredKeys<AdapterPortOf<M>> extends T[M][number] ? true : false;
}[AdapterMember] extends true ? true : false;

function methodsOf<const M extends keyof typeof ADAPTER_METHODS>(member: M) {
  return ADAPTER_METHODS[member].map((method) => [member, method] as const);
}

export const CORE_METHODS = [
  ...methodsOf('data'),
  ...methodsOf('supply'),
  ...methodsOf('profile'),
  ...methodsOf('probe'),
] as const;
