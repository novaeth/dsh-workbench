import type { BundleManager, InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketWriteRuntime } from '../market-transaction/market-runtime';
import type { BundleInstallOptions, BundleSupply, SupplyInstallOptions } from '../market-transaction/market-types';

export interface SyncRowsSnapshot {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly rows: readonly { readonly id: string; readonly name: string }[];
}

export interface MarketRoutePorts {
  readonly runtime: MarketWriteRuntime;
  readonly manager: BundleManager;
  readonly syncRows: () => SyncRowsSnapshot | undefined;
  readonly supplyAfter: (module: InstalledModule, change: BundleChange, options?: SupplyInstallOptions) => Promise<BundleSupply>;
  readonly rememberSource: (
    manager: BundleManager,
    pkg: string,
    registry: string | undefined,
    version?: string | undefined,
  ) => Promise<void>;
  readonly remove: (pkg: string) => Promise<BundleChange>;
}

export function callOf(
  ports: MarketRoutePorts,
  input: {
    readonly spec?: string | undefined;
    readonly options?: BundleInstallOptions | undefined;
    readonly registry?: string | undefined;
    readonly pkgHint?: string | undefined;
  } = {},
) {
  const { profileSupply, installPorts, approvalBuild, logging } = ports.runtime;
  return {
    spec: input.spec ?? '',
    options: input.options,
    pkgHint: input.pkgHint,
    registry: input.registry,
    modules: profileSupply.modules,
    command: profileSupply.command,
    seam: profileSupply.seam,
    supply: profileSupply.supply,
    manager: ports.manager,
    installed: profileSupply.installed,
    logger: logging.logger,
    ledger: profileSupply.ledger,
    runAll: installPorts.runAll,
    supplyAfter: ports.supplyAfter,
    rememberSource: ports.rememberSource,
    remove: ports.remove,
    profileDir: profileSupply.profileDir,
    buildApproval: approvalBuild.buildApproval,
    syncRows: ports.syncRows,
    reconcile: profileSupply.reconcile,
    outputOf: installPorts.outputOf,
  };
}

export type RouteCall = ReturnType<typeof callOf>;

