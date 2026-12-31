import type { MarketInstalledModule } from './market-index.js';
import type { NeedKind } from '../needs.js';
import type { UnitTitle } from '../unit.js';

export const BUNDLE_REGISTRIES_ROUTE = 'bundle-registries';

export const BUNDLE_INSPECT_ROUTE = 'bundle-inspect';

export const BUNDLE_REGISTRY_DEFAULT = 'default';
export const MODULE_VERSIONS_ROUTE = 'module-versions';
export const PACKAGE_REGISTRY_RESOURCE = 'package-registry';
export const PACKAGE_REGISTRY_PROBE_ROUTE = 'package-registry-probe';

export interface PackageRegistryPayload {
  readonly ok: true;
  readonly registry: string | null;
}

export type PackageRegistryProbeStatus = 'found' | 'not-found' | 'unreachable' | 'unavailable';

export interface PackageRegistryProbePayload {
  readonly status: PackageRegistryProbeStatus;
  readonly version?: string;
  readonly reason?: string;
}

export type BundleRegistry = string | null;

export interface BundleRegistries {
  readonly registry: BundleRegistry;
  readonly fallbackRegistries: readonly BundleRegistry[];
  readonly resolved: string | null;
}

export const BUNDLE_INSPECT_PROBLEMS = [
  'invalid-spec',
  'already-installed',
  'not-found',
  'not-a-package',
  'not-a-bundle',
  'not-a-workbench-module',
  'not-a-module-or-plugin',
  'module-builtin-missing',
  'network',
  'unknown',
] as const;

export type BundleInspectProblem = (typeof BUNDLE_INSPECT_PROBLEMS)[number];

export const BUNDLE_SPEC_KINDS = ['registry', 'path', 'git', 'tarball'] as const;

export type BundleSpecKind = (typeof BUNDLE_SPEC_KINDS)[number];

export interface BundleInspectionAccepted {
  readonly status: 'accepted';
  readonly kind: BundleSpecKind;
  readonly name?: string;
  readonly version?: string;
  readonly description?: string;
  readonly bundle: boolean | null;
  readonly registry: BundleRegistry;
  readonly host?: string;
  readonly origins?: readonly string[];
}

export interface BundleInspectionRefused {
  readonly status: 'refused';
  readonly problem: BundleInspectProblem;
  readonly reason: string;
  readonly registries?: readonly BundleRegistry[];
}

export interface BundleInspectionPlugin {
  readonly status: 'plugin';
  readonly pkg: string;
  readonly registry: BundleRegistry;
  readonly pluginName?: string;
  readonly version?: string;
}

export type BundleInspection =
  | BundleInspectionAccepted
  | BundleInspectionRefused
  | BundleInspectionPlugin;

export interface BundleRegistriesPayload {
  readonly available: boolean;
  readonly registries: BundleRegistries | null;
}

export interface BundleInspectionPayload {
  readonly inspection: BundleInspection;
}

export const BUNDLE_APPLICATIONS = ['applied', 'restart-required', 'overridden', 'failed', 'cancelled'] as const satisfies readonly string[];

export type BundleApplication = (typeof BUNDLE_APPLICATIONS)[number];

export const SHIPPED_APPLICATIONS = ['applied', 'restart-required', 'overridden'] as const satisfies readonly BundleApplication[];

export function isShippedApplication(value: string | undefined): boolean {
  return (SHIPPED_APPLICATIONS as readonly string[]).includes(value ?? '');
}

export function isEffectiveApplication(value: string | undefined): boolean {
  return value === 'applied' || value === 'restart-required';
}

export function isFailedApplication(value: string | undefined): boolean {
  return value === 'failed' || value === 'cancelled';
}

export const SELF_UPDATE_STATES = ['running', 'queued', 'ok', 'restored', 'failed', 'pending-restart'] as const;

export type SelfUpdateState = (typeof SELF_UPDATE_STATES)[number];

export const SELF_UPDATE_RUNNING_TTL_MS = 600_000;

export const SELF_UPDATE_QUEUED_TTL_MS = 43_200_000;

export const SELF_UPDATE_REASONS = ['occupied', 'incomplete'] as const;

export type SelfUpdateReason = (typeof SELF_UPDATE_REASONS)[number];

export const SELF_UPDATE_FAILURES = ['incompatible'] as const;

export type SelfUpdateFailure = (typeof SELF_UPDATE_FAILURES)[number];

export type SelfUpdateReinstallState = 'pending' | 'failed';

export interface SelfUpdateReinstall {
  readonly state: SelfUpdateReinstallState;
  readonly reason?: string;
  readonly attempts?: number;
  readonly at?: string;
}

export const SELF_UPDATE_STEP_KINDS = [
  'version',
  'install',
  'verify',
  'switch',
  'bundles',
  'prune',
  'marker',
  'expect-boot',
] as const;

export type SelfUpdateStepKind = (typeof SELF_UPDATE_STEP_KINDS)[number];

export interface SelfUpdateProgress {
  readonly done: number;
  readonly total: number;
  readonly step: SelfUpdateStepKind;
}

export interface WorkbenchSelfUpdate {
  readonly state: SelfUpdateState;
  readonly busy?: boolean;
  readonly migration?: boolean;
  readonly profile?: string;
  readonly from?: string;
  readonly to?: string;
  readonly version?: string;
  readonly at?: string;
  readonly reason?: SelfUpdateReason;
  readonly failure?: SelfUpdateFailure;
  readonly requirements?: Readonly<Record<string, string>>;
  readonly runtimeVersion?: string;
  readonly tail?: string;
  readonly reinstall?: SelfUpdateReinstall;
  readonly progress?: SelfUpdateProgress;
}

export const RESTART_REASONS = [
  'no-hmr',
  'package-moved',
  'host-module',
  'unmanaged-plugin',
  'module-comparison',
] as const;

export type RestartReason = (typeof RESTART_REASONS)[number];

export const BUNDLE_CHANGE_STAGES = ['install', 'enable', 'remove'] as const;

export type BundleChangeStage = (typeof BUNDLE_CHANGE_STAGES)[number];

export const BUNDLE_FAILURE_KINDS = [
  'pnpm-missing',
  'timeout',
  'not-found',
  'no-matching-version',
  'network',
  'disk-full',
  'permission',
  'build-blocked',
  'integrity',
  'unknown',
] as const;

export type BundleFailureKind = (typeof BUNDLE_FAILURE_KINDS)[number];

export interface BundlePackageResult {
  readonly exitCode: number;
  readonly output: string;
  readonly truncated: boolean;
  readonly logPath: string;
  readonly command?: string;
  readonly kind?: BundleFailureKind;
}

export interface BundleIncompatible {
  readonly name: string;
  readonly version: string;
  readonly runtimeVersion: string;
  readonly requirements: Readonly<Record<string, string>>;
}

export interface BundleChange {
  readonly application: BundleApplication;
  readonly stage: BundleChangeStage;
  readonly changed: boolean;
  readonly target: string;
  readonly bundle?: string;
  readonly version?: string;
  readonly errorCode?: string;
  readonly errorDetail?: string;
  readonly incompatible?: readonly BundleIncompatible[];
  readonly packageResult?: BundlePackageResult;
  readonly pendingBuilds?: readonly string[];
  readonly restartReason?: RestartReason;
  readonly failedAt?: 'registry' | 'spec-host';
}

export interface BundleInstallRequest {
  readonly spec: string;
  readonly registry?: BundleRegistry;
  readonly requestId?: string;
  readonly approvedBuilds?: readonly string[];
}

export const BUNDLE_CANCELLATIONS = ['cancelled', 'too-late', 'not-running'] as const;

export type BundleCancellation = (typeof BUNDLE_CANCELLATIONS)[number];

export const BUNDLE_VERSION_PROBLEMS = ['not-updatable', 'not-found', 'network', 'unknown'] as const;

export type BundleVersionProblem = (typeof BUNDLE_VERSION_PROBLEMS)[number];

export interface BundleRegistryAttempt {
  readonly registry: BundleRegistry;
  readonly problem?: BundleVersionProblem;
  readonly reason?: string;
}

export interface BundleVersionEntry {
  readonly version: string;
  readonly publishedAt?: string;
  readonly tags: readonly string[];
  readonly prerelease: boolean;
  readonly bundle: boolean;
  readonly deprecated?: string;
  readonly incompatible?: BundleIncompatible;
}

export interface BundleVersionListListed {
  readonly status: 'listed';
  readonly installed: string;
  readonly registry: BundleRegistry;
  readonly attempts: readonly BundleRegistryAttempt[];
  readonly versions: readonly BundleVersionEntry[];
  readonly omitted: number;
}

export interface BundleVersionListRefused {
  readonly status: 'refused';
  readonly problem: BundleVersionProblem;
  readonly reason: string;
  readonly attempts: readonly BundleRegistryAttempt[];
}

export type BundleVersionList = BundleVersionListListed | BundleVersionListRefused;

export const BUNDLE_UPDATE_STEPS = ['check', 'remove', 'install'] as const;

export type BundleUpdateStep = (typeof BUNDLE_UPDATE_STEPS)[number];

export interface BundleUpdateOutcome {
  readonly from: string;
  readonly to: string;
  readonly step: BundleUpdateStep;
  readonly change: BundleChange;
  readonly restore?: BundleChange;
}

export interface BundleUpdateRequest {
  readonly registry?: BundleRegistry;
  readonly requestId?: string;
}

export type BundleSupplyState = 'not-a-module' | 'no-needs' | 'installed' | 'failed' | 'pending-restart';

export interface BundleSupplyNeed {
  readonly kind: NeedKind;
  readonly name: string;
}

export type BundleSupplyFailureCause =
  | 'build-blocked'
  | 'env-missing'
  | 'no-install-method'
  | 'command-failed';

export interface BundleModulePayload {
  readonly kind: 'module' | 'not-module' | 'unknown';
  readonly pkg: string;
  readonly unit?: string;
  readonly version?: string;
}

export interface BundleSupplyPayload {
  readonly state: BundleSupplyState;
  readonly reason?: string;
  readonly pendingBuilds?: readonly string[];
  readonly need?: BundleSupplyNeed;
  readonly remaining?: readonly BundleSupplyNeed[];
  readonly cause?: BundleSupplyFailureCause;
}

export type PluginPackageKind = 'runtime-plugin';

export function isPluginPackageKind(kind: unknown): kind is PluginPackageKind {
  return kind === 'runtime-plugin';
}

export interface BundleInstalledPlugin {
  readonly kind: PluginPackageKind;
  readonly pkg: string;
  readonly name?: string;
}

export interface BundleInstallPayload {
  readonly change: BundleChange;
  readonly module: BundleModulePayload;
  readonly supply: BundleSupplyPayload;
  readonly plugin?: BundleInstalledPlugin;
}

export interface BundleRemovePayload {
  readonly change: BundleChange;
  readonly keptFor: readonly string[];
}

export interface BundleCancellationPayload {
  readonly cancellation: BundleCancellation | null;
}

export interface ModuleUpdateBlock {
  readonly kind: 'needs-workbench' | 'incompatible' | 'unverified';
  readonly requirements?: Readonly<Record<string, string>>;
  readonly runtimeVersion?: string;
}

export type LatestUnavailable = 'local' | 'no-registry' | 'not-registry' | 'probe-failed';

export interface ModuleVersion {
  readonly unit: string;
  readonly pkg: string;
  readonly installed: string;
  readonly registryManaged?: boolean;
  readonly title?: UnitTitle;
  readonly latest?: string;
  readonly latestBlocked?: ModuleUpdateBlock;
  readonly installedBlocked?: ModuleUpdateBlock;
  readonly incompatible?: ModuleUpdateBlock;
  readonly latestUnavailable?: LatestUnavailable;
  readonly local?: boolean;
  readonly refused?: readonly string[];
  readonly market?: MarketInstalledModule;
  readonly versions?: BundleVersionList;
  readonly spec?: string;
  readonly declared?: string;
  readonly registry?: string;
}

export interface WorkbenchVersion {
  readonly pkg: string;
  readonly installed: string;
  readonly registryManaged?: boolean;
  readonly latest?: string;
  readonly latestBlocked?: ModuleUpdateBlock;
  readonly running?: string;
  readonly diskOlder?: boolean;
  readonly local?: boolean;
  readonly spec?: string;
  readonly registry?: string;
  readonly dshVersion?: string;
  readonly broken?: boolean;
  readonly rescue?: string;
  readonly followUp?: {
    readonly id: string;
    readonly kind: 'data-migration';
    readonly hard: boolean;
  };
}

export interface UnreadableModule {
  readonly pkg: string;
  readonly reason: string;
}

export interface ModuleVersionsPayload {
  readonly ok?: true;
  readonly modules: readonly ModuleVersion[];
  readonly unreadable?: readonly UnreadableModule[];
  readonly workbench?: WorkbenchVersion;
  readonly selfUpdate?: WorkbenchSelfUpdate;
}
