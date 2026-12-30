import type { DshHostContext } from '../../api/dsh.js';
import type { DiagRecorder } from '../runtime/diag/diag-records.js';
import type { Seam } from '../seam/run.js';
import type { BrowserExtension, RuntimeCapabilities, RuntimeProfile } from '../../contract/capabilities.js';
import type { BrowserCaptureRow } from '../../contract/readers/data.js';
import type { PluginPackageKind } from '../../contract/protocol/bundle-install.js';
import type { LibInstallCommand, LibNeed, SupplySource } from '../../contract/needs.js';
import type { NeedProbeInput, UnitCapability } from '../../contract/unit/unit-capability.js';
import type { DataReader } from '../../contract/readers/data.js';
import type { LibRunner } from '../../contract/readers/runner.js';
import type { WorkbenchSelfUpdate } from '../../contract/protocol/bundle-install.js';
import type { ConfigSyncApplyReply, ConfigSyncRouteReply } from '../../contract/protocol/config-sync.js';
import type { ProfileCreateApplyReply, ProfileCreateRouteReply } from '../../contract/protocol/profile-create.js';
import type {
  BundleManager,
  RegistryNotebook,
  RuntimeStatus,
  SelfUpdateRequest,
  SelfUpdateStart,
} from './adapter-types.js';
import type { InstalledRoster } from '../supply/install/installed-module.js';
import type { PostResource, RouteHandler, RouteTable } from '../runtime/http.js';
import type { PluginSourceOptions, ResolvedPluginSource } from '../../contract/plugin-source.js';
import type { ReleasePartsCheck } from '../supply/release/release-probe.js';
import type { BrowserBridgePort } from './browser-bridge.js';
import type { UnitOwnedFace } from '../unit/face/unit-face.js';

export interface LoggerLike {
  info?(message: string): void;
  warn?(message: string): void;
}

export interface ProfilePort {
  dirOf(ctx: DshHostContext): string | null;
  selfUpdateView(profile: string): WorkbenchSelfUpdate | undefined;
}

export type SupplyPluginSource = ResolvedPluginSource;

export interface SupplyPackageRoute {
  readonly kind: PluginPackageKind | 'dsh-bundle' | 'dsh-module' | 'neither';
  readonly pkg?: string;
  readonly pluginName?: string;
}

export interface SupplyRelease {
  readonly installed?: string;
  readonly latest?: string;
  readonly missing?: readonly string[];
}

export interface InstalledPluginSite {
  readonly name: string;
  readonly version: string;
  readonly commands: readonly string[];
}

export interface SupplyNpmRef {
  readonly name: string;
  readonly version?: string;
}

export interface SupplyPluginInstallOptions {
  readonly spec: string;
  readonly command: string;
  readonly registry?: string | undefined;
  readonly pluginName?: string | undefined;
}

export interface SupplyLatestOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly registry: string;
  readonly force?: boolean;
  readonly prereleaseChannels?: readonly string[];
}

export interface SupplyMissingPartsOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly registry: string;
  readonly version: string;
  readonly force?: boolean;
  readonly rootReady?: boolean | undefined;
}

export interface SupplyVersionManifestOptions {
  readonly seam: Seam;
  readonly name: string;
  readonly version: string;
  readonly registry: string;
  readonly force?: boolean;
}

export interface SupplyProbeReleaseOptions {
  readonly seam: Seam;
  readonly package: string;
  readonly registry?: string | undefined;
  readonly force?: boolean;
  readonly check?: boolean;
  readonly prereleaseChannels?: readonly string[];
}

export interface EnvSupplyPort {
  resolvePluginSource(
    source: SupplySource | undefined,
    env: Readonly<Record<string, string | undefined>>,
    options?: PluginSourceOptions,
  ): ResolvedPluginSource;
  libInstallCommand: LibInstallCommand;
  libUninstallCommand(options: { readonly need: LibNeed }): string;
  pluginInstallPlan(options: SupplyPluginInstallOptions): ResolvedPluginSource;
  recoveryCommand(options: { readonly profile: string; readonly version: string }): string;
  latestVersion(options: SupplyLatestOptions): Promise<string | undefined>;
  missingReleaseParts(options: SupplyMissingPartsOptions): Promise<ReleasePartsCheck>;
  probeRelease(options: SupplyProbeReleaseOptions): Promise<SupplyRelease | undefined>;
  versionManifestOf(options: SupplyVersionManifestOptions): Promise<Readonly<Record<string, unknown>> | undefined>;
  splitNpmSpec(spec: string): SupplyNpmRef | undefined;
}

export interface ModulePort {
  isolatedRoot(): string;
  isolatedHome(): string;
  pluginPackagePrefix?(): string;
  pluginManifestFile?(): string;
  cliCatalogPath?(): string;
  vendorPluginsDir?(): string;
  installedPluginSites?(): Promise<readonly InstalledPluginSite[] | undefined>;
  buildPolicyDirs?(): readonly string[];
  runtimeInstallCommand?(): string;
  beforeLibInstall(): void;
  afterLibInstall(): void;
  profileDirOf(ctx: DshHostContext): string | null;
  installedRoster(dir: string | null): InstalledRoster;
  readBundleManager(ctx: DshHostContext): BundleManager | undefined;
  createRegistryNotebook(dir: string | null): RegistryNotebook;
  registryDeclarationOf(options: {
    readonly seam: Seam;
    readonly name: string;
    readonly registry: string;
    readonly force?: boolean;
  }): Promise<unknown>;
  pathDeclarationOf(spec: string): unknown;
  declarationRefusalOf(name: string, raw: unknown): readonly string[];
  refusalReason(): string;
  packageRouteOf(options: {
    readonly spec: string;
    readonly seam?: Seam | undefined;
    readonly registry?: string | undefined;
    readonly force?: boolean;
  }): Promise<SupplyPackageRoute | undefined>;
  isNewerVersion(left: string, right: string): boolean;
  startSelfUpdate(request: SelfUpdateRequest, onError: (message: string) => void): SelfUpdateStart;
}

export interface SupplyPort {
  readonly env: EnvSupplyPort;
  readonly modules: ModulePort;
}

export interface ProbeUnitsOptions {
  readonly seam: Seam;
  readonly runtimeCommands: Readonly<Record<string, string>>;
  readonly units: readonly NeedProbeInput[];
  readonly force?: boolean;
}

export interface ProbePreflightInput {
  readonly routes: RouteTable;
  readonly ctx: DshHostContext;
  readonly seam: Seam;
  readonly runtimeCommands: Readonly<Record<string, string>>;
  readonly runtimeCapabilities: RuntimeCapabilities;
  readonly runtimeCheck?: (() => Promise<RuntimeCheck>) | undefined;
  readonly runtimeLabel?: string | undefined;
  readonly warmReads: () => readonly (readonly string[])[];
  readonly extension?: (() => BrowserExtension | undefined) | undefined;
  readonly extensionDir?: string | undefined;
  readonly diag?: DiagRecorder | undefined;
}

export interface ProbePort {
  probeUnits(options: ProbeUnitsOptions): Promise<UnitCapability[]>;
  registerPreflight(input: ProbePreflightInput): void;
  declaredPluginCommands?(profileDir: string | null): ReadonlyMap<string, ReadonlySet<string>>;
}

export interface RuntimeSeedOptions {
  readonly corePackageUrl: string;
  readonly log: (message: string) => void;
}

export type { BrowserExtension, RuntimeCapabilities, RuntimeProfile, RuntimeTerms } from '../../contract/capabilities.js';

export interface RuntimeCheck {
  readonly ok: boolean;
  readonly detail: string;
}

export interface RuntimeCommandSurface {
  readonly name: string;
  readonly pluginPrefix: string;
  invoke(site: string, command?: string): string;
  help(site: string): string;
  commandResult?(stdout: string): unknown;
  browserCapture?(text: string): readonly BrowserCaptureRow[];
  background?(command: string, argv: readonly string[]): string;
  readonly authorHint?: string;
}

export interface RuntimePort {
  packageRoot(moduleUrl: string): string;
  capabilities(ctx: DshHostContext): RuntimeCapabilities;
  profile?(ctx: DshHostContext): RuntimeProfile;
  platformName?(ctx: DshHostContext): string;
  commandSurface?(ctx: DshHostContext): RuntimeCommandSurface | undefined;
  check?(ctx: DshHostContext): Promise<RuntimeCheck>;
  commands(ctx: DshHostContext): Readonly<Record<string, string>>;
  runners(ctx: DshHostContext, data: DataReader): Readonly<Record<string, LibRunner>>;
  health(ctx: DshHostContext): Readonly<Record<string, RuntimeStatus>>;
  seed(ctx: DshHostContext, options: RuntimeSeedOptions): void;
  frontApp?(ctx: DshHostContext): Promise<string | undefined>;
  bringToFront?(ctx: DshHostContext, app: string): Promise<boolean>;
  raiseBrowser?(ctx: DshHostContext): Promise<boolean>;
  browserExtension?(ctx: DshHostContext): BrowserExtension | undefined;
  browserBridge?(ctx: DshHostContext): BrowserBridgePort | undefined;
}

export interface PluginDeclarationSource {
  readonly pkg: string;
  readonly declaration: unknown;
}

export interface PluginRowRef {
  readonly id: string;
  readonly pkg: string;
  readonly name?: string | undefined;
}

export interface PluginRowsSource {
  listPlugins(workspace: string | null): readonly PluginRowRef[];
  subscribe?(listener: () => void): () => void;
}

export interface PluginUnitsPort {
  refresh(options?: { readonly force?: boolean }): Promise<unknown>;
  touch(): void;
  report(): unknown;
  dispose(): void;
}

export interface PluginUnitsInput {
  readonly registry: PluginUnitRegistry;
  readonly rows: () => readonly PluginRowRef[];
  readonly declared: (plugin: string) => ReadonlySet<string>;
  readonly toolNames?: () => ReadonlySet<string>;
  readonly logger?: LoggerLike | undefined;
}

export interface PluginUnitRegistry {
  registerPlugin(face: UnitOwnedFace): () => void;
}

export interface PluginSurface {
  declarationLookup(profileDir: string | null): (unit: string) => PluginDeclarationSource | undefined;
  createUnits(input: PluginUnitsInput): PluginUnitsPort;
  declaredPluginCommands?(profileDir: string | null): ReadonlyMap<string, ReadonlySet<string>>;
}

export interface ConfigSyncInput {
  readonly home: string;
  readonly self: string;
  readonly profileDir: string | null;
  readonly reconcile?: (() => Promise<boolean | void>) | undefined;
}

export interface ProfileCreateInput {
  readonly home: string;
  readonly self: string;
  readonly packageRoot: string;
  readonly runSetup?:
    | ((env: Readonly<Record<string, string>>) => Promise<{ ok: boolean; log: string }>)
    | undefined;
}

export interface HostActions {
  configSyncHandler(input: ConfigSyncInput): RouteHandler<ConfigSyncRouteReply>;
  profileCreateHandler(input: ProfileCreateInput): RouteHandler<ProfileCreateRouteReply>;
  configSyncAction(input: ConfigSyncInput): PostResource<ConfigSyncApplyReply>;
  profileCreateAction(input: ProfileCreateInput): PostResource<ProfileCreateApplyReply>;
}
