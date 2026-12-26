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
  readonly pkg?: string | undefined;
  readonly version?: string | undefined;
  readonly label?: string | undefined;
  readonly origin?: string | undefined;
  readonly selfUpdateAt?: number | undefined;
}

export interface MarketWriteIntent extends MarketWriteContext {
  readonly action: ProvisionAction;
  readonly target: string;
  readonly verb: MarketActionVerb;
  readonly kind: ActivityKind;
  readonly landing: LandingKind;
}

export interface MarketWriteIntentInput extends Omit<MarketWriteIntent, 'verb' | 'kind' | 'landing'> {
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

const DEFAULT_VERB: Readonly<Record<ProvisionAction, MarketActionVerb>> = {
  install: 'install',
  update: 'update-deps',
  uninstall: 'remove',
  'install-bundle': 'install',
  'install-version': 'update-version',
  'update-bundle': 'update',
  'remove-bundle': 'remove',
  'cancel-install': 'remove',
  'update-dependency': 'update-deps',
  'update-plugin': 'update',
  'uninstall-plugin': 'remove',
  'update-workbench': 'update-workbench',
  'migrate-workbench': 'migrate-workbench',
  'dismiss-followup': 'dismiss-followup',
};

const KINDS: ReadonlyArray<readonly [ActivityKind, readonly ProvisionAction[]]> = [
  ['installing', ['install', 'install-bundle']],
  ['updating-deps', ['update', 'update-dependency']],
  ['removing', ['uninstall', 'remove-bundle', 'uninstall-plugin', 'cancel-install']],
  ['updating', ['install-version', 'update-bundle', 'update-plugin', 'update-workbench']],
  ['migrating', ['migrate-workbench']],
  ['dismissing', ['dismiss-followup']],
];

const LANDINGS: ReadonlyArray<readonly [LandingKind, readonly ProvisionAction[]]> = [
  ['roster', ['install', 'install-bundle', 'update-bundle']],
  ['capability', ['update']],
  ['removal', ['uninstall', 'remove-bundle', 'uninstall-plugin']],
  ['version', ['install-version']],
  ['none', ['cancel-install', 'dismiss-followup']],
  ['shared', ['update-dependency']],
  ['plugin', ['update-plugin']],
  ['workbench', ['update-workbench']],
  ['migration', ['migrate-workbench']],
];

function tableOf<V extends string>(
  groups: readonly (readonly [V, readonly ProvisionAction[]])[],
): Readonly<Record<ProvisionAction, V>> {
  return Object.fromEntries(
    groups.flatMap(([value, actions]) => actions.map((action) => [action, value] as const)),
  ) as Readonly<Record<ProvisionAction, V>>;
}

const KIND_OF = tableOf(KINDS);
const LANDING_OF = tableOf(LANDINGS);

export function marketWriteIntentOf(input: MarketWriteIntentInput): MarketWriteIntent {
  const verb = input.verb ?? DEFAULT_VERB[input.action];
  const kind =
    input.action === 'install' && verb === 'install-deps' ? 'installing-deps' : KIND_OF[input.action];
  return {
    action: input.action,
    target: input.target,
    verb,
    kind,
    landing: LANDING_OF[input.action],
    ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
    ...(input.pkg === undefined ? {} : { pkg: input.pkg }),
    ...(input.version === undefined ? {} : { version: input.version }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.origin === undefined ? {} : { origin: input.origin }),
    ...(input.selfUpdateAt === undefined ? {} : { selfUpdateAt: input.selfUpdateAt }),
  };
}
