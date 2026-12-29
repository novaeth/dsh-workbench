import type { ApiResponse, InstallFailure, Translate, WriteOutcome } from '@dsh-workbench/shared';
import type {
  BundleChange,
  BundleInspectionPayload,
  BundleInspectProblem,
  BundleInstalledPlugin,
  BundleModulePayload,
  BundleRegistriesPayload,
  BundleSupplyPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstallRoute } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { MarketAddTaskOutcome, MarketAddTaskInput } from '../../rightbar/market-detail/market-add-task-types';
import type { MarketAddTaskFailure } from '../../rightbar/market-detail/market-add-task-late';
import type { RegistryPrefs } from './add-module-registry-prefs';
import type { RegistryChoice, RegistryOption } from '../registry/registry-choice';
import type { StoreSession } from '@/shared/hooks/store-kit';

export type AddModulePhase = 'idle' | 'inspecting' | 'preview' | 'installing' | 'result';

export type PreviewSource =
  | { readonly kind: 'registry'; readonly registry: string }
  | {
      readonly kind: 'git';
      readonly repo: string;
      readonly ref?: string;
      readonly refKind?: 'commit' | 'branch';
      readonly dir?: string;
    }
  | { readonly kind: 'path'; readonly dir: string }
  | { readonly kind: 'tarball' };

export interface PreviewFacts {
  readonly name?: string | undefined;
  readonly version?: string | undefined;
  readonly description?: string | undefined;
}

export interface AddModulePreview {
  readonly kind: 'module' | 'plugin';
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly source: PreviewSource;
  readonly pluginName?: string;
  readonly origins: readonly string[];
}

export interface AddModuleOutcome {
  readonly change: BundleChange;
  readonly module: BundleModulePayload;
  readonly supply: BundleSupplyPayload;
  readonly plugin?: BundleInstalledPlugin;
}

export interface AddModuleTarget {
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
}

export interface AddModuleInstallTarget extends AddModuleTarget {
  readonly spec: string;
}

export interface AddModulePreset extends AddModuleTarget {
  readonly spec: string;
  readonly name?: string | undefined;
  readonly version?: string | undefined;
  readonly description?: string | undefined;
  readonly autoInstall?: boolean | undefined;
}

export interface AddModuleProblem {
  readonly problem: BundleInspectProblem;
  readonly reason: string;
}

export interface AddModuleSnapshot {
  readonly spec: string;
  readonly choice: RegistryChoice;
  readonly custom: string;
  readonly registryOpen: boolean;
  readonly guideOpen: boolean;
  readonly phase: AddModulePhase;
  readonly choices: readonly RegistryOption[];
  readonly problem: AddModuleProblem | null;
  readonly preview: AddModulePreview | null;
  readonly outcome: AddModuleOutcome | null;
  readonly failure: string | null;
  readonly installFailure: InstallFailure | null;
  readonly requestId: string | null;
  readonly removing: boolean;
  readonly cancelling: boolean;
  readonly builds: readonly string[];
  readonly failureBuilds: readonly string[];
}

export interface AddModuleIntents {
  setSpec(value: string): void;
  setChoice(choice: RegistryChoice): void;
  setCustom(value: string): void;
  toggleRegistry(): void;
  closeRegistry(): void;
  toggleGuide(): void;
  check(): void;
  edit(): void;
  install(builds?: readonly string[], target?: AddModuleInstallTarget): void;
  cancelInstall(requestId?: string): void;
  removeIt(pkg?: string): void;
}

export type AddModuleState = AddModuleSnapshot & AddModuleIntents;

export interface AddModuleTexts {
  readonly failed: string;
  readonly inspectTimeout: string;
  readonly inspectFailed: string;
}

export interface AddModuleLedger {
  begin(input: MarketAddTaskInput): boolean;
  settle(requestId: string, outcome: MarketAddTaskOutcome): void;
  fail(requestId: string, failure: MarketAddTaskFailure): void;
  unresponsive(requestId: string): void;
}

export interface AddModuleClock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AddModuleRegistryPrefs {
  read(): RegistryPrefs;
  writeChoice(choice: RegistryChoice): void;
  writeCustom(value: string): void;
}

export interface AddModuleSessionDeps {
  readonly preset?: AddModulePreset | undefined;
  readonly readInspection: (spec: string, registry: string | undefined) => Promise<ApiResponse<BundleInspectionPayload>>;
  readonly readRegistries: () => Promise<ApiResponse<BundleRegistriesPayload>>;
  readonly write: (body: Record<string, unknown>) => Promise<WriteOutcome<unknown>>;
  readonly registryPrefs: AddModuleRegistryPrefs;
  readonly ledger: AddModuleLedger;
  readonly onInstalled: (kind?: 'installed' | 'removed') => void;
  readonly dropCapabilityConclusion: (unit: string) => void;
  readonly translate: () => Translate;
  readonly texts: () => AddModuleTexts;
  readonly newRequestId: () => string;
  readonly clock: AddModuleClock;
}

export interface AddModuleSession extends AddModuleIntents, StoreSession<AddModuleSnapshot> {
  start(): void;
}
