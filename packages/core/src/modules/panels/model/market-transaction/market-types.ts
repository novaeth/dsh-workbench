import type { Need } from '@dsh-workbench/shared';
import type { ActivityKept, ProgressStep } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { PluginPlanStep } from '@dsh-workbench/shared/host-internal/plugin';
import type { ProvisionAction } from '@dsh-workbench/shared/host-internal/unit';
import type { ProvisionInstallRoute } from '@dsh-workbench/shared/host-internal/supply';
import type {
  BundleCancellation,
  BundleChange,
  BundleInstalledPlugin,
  BundleSupplyFailureCause,
  BundleSupplyNeed,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { UnitCapability } from '@dsh-workbench/shared/host-internal/unit';
import type { SharedDependency } from './market-dependency';

export type ActionProgress = ProgressStep;

export type PluginKept = ActivityKept;

export interface PluginUninstallOutcome {
  readonly removed: boolean;
  readonly name?: string;
  readonly kept?: PluginKept;
}

export interface PluginUpdateOutcome {
  readonly name?: string;
}

export type ActionProgressReport = (progress: ActionProgress) => void;

export interface InstallRunOptions {
  readonly signal?: AbortSignal | undefined;
  readonly report?: ActionProgressReport | undefined;
  readonly source?: string | undefined;
}

export interface InstallRunner {
  run(line: string, optional?: boolean): Promise<void>;
  runAll(steps: readonly PluginPlanStep[], options?: InstallRunOptions): Promise<void>;
  outputOf(): string;
}

export type MarketAction = ProvisionAction;

export interface MarketEntry {
  readonly unit: string;
  readonly titleKey: string;
  readonly needs: readonly Need[];
  readonly capability: UnitCapability;
}

export interface UninstallResult {
  readonly entry: MarketEntry;
  readonly keptFor: readonly string[];
  readonly change?: BundleChange;
}

export interface BundleInstallOptions {
  readonly registry?: string | undefined;
  readonly approvedBuilds?: readonly string[] | undefined;
  readonly requestId?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly route?: ProvisionInstallRoute | undefined;
  readonly pkg?: string | undefined;
  readonly report?: ActionProgressReport | undefined;
  readonly quiet?: boolean | undefined;
}

export interface SupplyInstallOptions {
  readonly approvedBuilds?: readonly string[] | undefined;
  readonly report?: ActionProgressReport | undefined;
}

export type BundleSupply =
  | { readonly state: 'not-a-module' }
  | { readonly state: 'no-needs' }
  | { readonly state: 'installed'; readonly entry: MarketEntry }
  | {
      readonly state: 'failed';
      readonly reason: string;
      readonly pendingBuilds?: readonly string[] | undefined;
      readonly need?: BundleSupplyNeed | undefined;
      readonly remaining?: readonly BundleSupplyNeed[] | undefined;
      readonly cause?: BundleSupplyFailureCause | undefined;
    }
  | { readonly state: 'pending-restart' };

export interface BundleInstallOutcome {
  readonly change: BundleChange;
  readonly module: InstalledModule;
  readonly supply: BundleSupply;
  readonly depRefresh?: { readonly state: 'failed'; readonly reason: string } | undefined;
  readonly plugin?: BundleInstalledPlugin;
  readonly restored?: string;
  readonly remedy?: { readonly command: string };
}

export type UpdateBundleResult =
  | { readonly kind: 'bundle'; readonly outcome: BundleInstallOutcome }
  | { readonly kind: 'module'; readonly entry?: MarketEntry };

export interface BundleRemoveOutcome {
  readonly change: BundleChange;
  readonly keptFor: readonly string[];
}

export interface MarketService {
  list(): Promise<{ readonly modules: MarketEntry[]; readonly shared: readonly SharedDependency[] }>;
  install(unit: string, options?: SupplyInstallOptions): Promise<MarketEntry>;
  update(unit: string, options?: SupplyInstallOptions): Promise<MarketEntry>;
  uninstall(unit: string, options?: SupplyInstallOptions): Promise<UninstallResult>;
  updateDependency(id: string, options?: SupplyInstallOptions): Promise<readonly SharedDependency[]>;
  installBundle(spec: string, options?: BundleInstallOptions): Promise<BundleInstallOutcome>;
  replaceBundle(spec: string, options?: BundleInstallOptions): Promise<BundleInstallOutcome>;
  updateBundle(unit: string, options?: SupplyInstallOptions): Promise<UpdateBundleResult>;
  updateWorkbench(pkg: string, options?: SupplyInstallOptions): Promise<BundleInstallOutcome>;
  migrateWorkbench(options?: SupplyInstallOptions): Promise<{ readonly added: number; readonly files: number }>;
  dismissFollowUp(id: string, options?: SupplyInstallOptions): Promise<void>;
  removeBundle(pkg: string, options?: SupplyInstallOptions): Promise<BundleRemoveOutcome>;
  cancelInstall(requestId: string): Promise<BundleCancellation | null>;
  updatePlugin(pkg: string, options?: SupplyInstallOptions): Promise<PluginUpdateOutcome>;
  uninstallPlugin(pkg: string, options?: SupplyInstallOptions): Promise<PluginUninstallOutcome>;
}
