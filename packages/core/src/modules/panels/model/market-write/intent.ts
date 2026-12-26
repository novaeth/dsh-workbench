import type { ActivityKind, LandingKind, MarketActionVerb } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ProvisionAction } from '@dsh-workbench/shared/host';
import type { BundleCancellation } from '@/kernel/contract/bundle-install';
import type { SharedDependency } from '../market-install/market-dependency';
import type {
  BundleInstallOptions,
  BundleInstallOutcome,
  BundleRemoveOutcome,
  MarketEntry,
  SupplyInstallOptions,
  UninstallResult,
  UpdateBundleResult,
} from '../market-update/market-types';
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

interface ActionMeta {
  readonly verb: MarketActionVerb;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
}

const ACTION_META_GROUPS: ReadonlyArray<readonly [ActionMeta, readonly ProvisionAction[]]> = [
  [{ verb: 'update-deps', kind: 'updating-deps', landing: 'capability' }, ['update']],
  [{ verb: 'update-version', kind: 'updating', landing: 'version' }, ['install-version']],
  [{ verb: 'update', kind: 'updating', landing: 'roster' }, ['update-bundle']],
  [{ verb: 'install', kind: 'installing', landing: 'roster' }, ['install', 'install-bundle']],
  [{ verb: 'update-deps', kind: 'updating-deps', landing: 'shared' }, ['update-dependency']],
  [{ verb: 'remove', kind: 'removing', landing: 'none' }, ['cancel-install']],
  [{ verb: 'update', kind: 'updating', landing: 'plugin' }, ['update-plugin']],
  [{ verb: 'remove', kind: 'removing', landing: 'removal' }, ['uninstall', 'remove-bundle', 'uninstall-plugin']],
  [{ verb: 'update-workbench', kind: 'updating', landing: 'workbench' }, ['update-workbench']],
  [{ verb: 'migrate-workbench', kind: 'migrating', landing: 'migration' }, ['migrate-workbench']],
  [{ verb: 'dismiss-followup', kind: 'dismissing', landing: 'none' }, ['dismiss-followup']],
];

function metaOf(action: ProvisionAction): ActionMeta {
  for (const [meta, actions] of ACTION_META_GROUPS) {
    if (actions.includes(action)) return meta;
  }
  throw new Error(`市场写入动作没有元数据：${action}`);
}

function targetOf(input: MarketWriteIntentInput): string {
  const action = input.action;
  if (action === 'update-dependency') return `shared:${input.id ?? ''}`;
  if (action === 'install-bundle' || action === 'install-version' || action === 'remove-bundle') {
    if (input.spec !== undefined || input.name !== undefined) return `spec:${input.spec ?? input.name ?? ''}`;
    return input.unit === undefined ? 'spec:' : `unit:${input.unit}`;
  }
  if (action === 'update-plugin' || action === 'uninstall-plugin') return `plugin:${input.name ?? ''}`;
  if (action === 'update-workbench' || action === 'migrate-workbench') return 'workbench:self';
  if (action === 'dismiss-followup') return `followup:${input.id ?? ''}`;
  return `unit:${input.unit ?? ''}`;
}

export function marketWriteIntentOf(input: MarketWriteIntentInput): MarketWriteIntent {
  const meta = metaOf(input.action);
  const verb = input.verb ?? meta.verb;
  const kind =
    input.action === 'install' && verb === 'install-deps' ? 'installing-deps' : meta.kind;
  return {
    action: input.action,
    target: targetOf(input),
    verb,
    kind,
    landing: meta.landing,
    ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.origin === undefined ? {} : { origin: input.origin }),
  };
}
