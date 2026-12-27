import type { ActivityKind, LandingKind, MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { provisionActionSpecOf, provisionJournalTargetOf, provisionTargetOf } from '@dsh-workbench/shared/host';
import type { ProvisionAction, ProvisionActionSpec } from '@dsh-workbench/shared/host';
import type { BundleCancellation } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { SharedDependency } from '../market-transaction/market-dependency';
import type {
  BundleInstallOptions,
  BundleInstallOutcome,
  BundleRemoveOutcome,
  MarketEntry,
  SupplyInstallOptions,
  UninstallResult,
  UpdateBundleResult,
} from '../market-transaction/market-types';
import type { PluginUninstallOutcome, PluginUpdateOutcome } from '../publish/plugin-actions';

interface MarketWriteContext {
  readonly requestId?: string | undefined;
  readonly label?: string | undefined;
  readonly origin?: string | undefined;
}

export interface MarketWriteIntent extends MarketWriteContext {
  readonly action: ProvisionAction;
  readonly target: string;
  readonly verb: MarketActionVerb;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
}

interface MarketWriteIdentifiers {
  readonly id?: string | undefined;
  readonly unit?: string | undefined;
  readonly spec?: string | undefined;
  readonly name?: string | undefined;
}

export interface MarketWriteIntentInput
  extends Omit<MarketWriteIntent, 'verb' | 'kind' | 'landing' | 'target'>,
    MarketWriteIdentifiers {
  readonly verb?: MarketActionVerb | undefined;
}

export type MarketWriteSupplyOptions = SupplyInstallOptions & { readonly intent: MarketWriteIntent };
export type MarketWriteBundleOptions = BundleInstallOptions & { readonly intent: MarketWriteIntent };

export interface MarketWriter {
  list(): Promise<{ readonly modules: MarketEntry[]; readonly shared: readonly SharedDependency[] }>;
  install(unit: string, options: MarketWriteSupplyOptions): Promise<MarketEntry>;
  update(unit: string, options: MarketWriteSupplyOptions): Promise<MarketEntry>;
  uninstall(unit: string, options: MarketWriteSupplyOptions): Promise<UninstallResult>;
  updateDependency(id: string, options: MarketWriteSupplyOptions): Promise<readonly SharedDependency[]>;
  installBundle(spec: string, options: MarketWriteBundleOptions): Promise<BundleInstallOutcome>;
  replaceBundle(spec: string, options: MarketWriteBundleOptions): Promise<BundleInstallOutcome>;
  updateBundle(unit: string, options: MarketWriteSupplyOptions): Promise<UpdateBundleResult>;
  updateWorkbench(pkg: string, options: MarketWriteSupplyOptions): Promise<BundleInstallOutcome>;
  migrateWorkbench(options: MarketWriteSupplyOptions): Promise<{ readonly added: number; readonly files: number }>;
  dismissFollowUp(id: string, options: MarketWriteSupplyOptions): Promise<void>;
  removeBundle(pkg: string, options: MarketWriteSupplyOptions): Promise<BundleRemoveOutcome>;
  cancelInstall(requestId: string): Promise<BundleCancellation | null>;
  updatePlugin(pkg: string, options: MarketWriteSupplyOptions): Promise<PluginUpdateOutcome>;
  uninstallPlugin(pkg: string, options: MarketWriteSupplyOptions): Promise<PluginUninstallOutcome>;
}

function specOf(action: ProvisionAction): ProvisionActionSpec {
  const spec = provisionActionSpecOf(action);
  if (spec === undefined) throw new Error(`市场写入动作没有元数据：${action}`);
  return spec;
}

export function marketWriteIntentOf(input: MarketWriteIntentInput): MarketWriteIntent {
  const spec = specOf(input.action);
  const verb = input.verb ?? spec.meta.verb;
  const kind = spec.kindByVerb?.[verb] ?? spec.meta.kind;
  return {
    action: input.action,
    target: provisionJournalTargetOf(input.action, input),
    verb,
    kind,
    landing: spec.meta.landing,
    ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.origin === undefined ? {} : { origin: input.origin }),
  };
}

export function marketWriteIntentFor(action: ProvisionAction, value = ''): MarketWriteIntent {
  return marketWriteIntentOf({ action, [provisionTargetOf(action)]: value } as MarketWriteIntentInput);
}
