import type { UnitManifest } from '@dsh-workbench/shared';
import type { BundleManager, InstalledModule, ProfileModule, ProfilePackage, RegistryNotebook, SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import type { ProfileReload } from '@dsh-workbench/shared/host-internal/profile';
import type { PluginLedger } from '../model/publish/plugin-ledger';
import type { PluginReferences } from '../model/publish/plugin-actions';
import type { WorkbenchFollowUpDeps } from '../model/market-transaction/market-workbench-update';
import type { MarketApprovalBuild, MarketWriteRuntime } from '../model/market-transaction/market-runtime';
import type { InstallRunner } from '../model/market-transaction/market-types';
import { createMarketWriteRuntime } from '../model/market-transaction/market-runtime';

export interface MarketRuntimeFixtureOptions {
  readonly command?: string;
  readonly supply?: SupplyPort;
  readonly manifests?: readonly UnitManifest[];
  readonly manifestsNow?: (() => readonly UnitManifest[]) | undefined;
  readonly probe?: UnitMountDeps['probe'];
  readonly seam?: Seam | undefined;
  readonly installed?: ((pkg: string) => InstalledModule) | undefined;
  readonly modules?: (() => readonly { readonly pkg: string }[]) | undefined;
  readonly workbench?: ((pkg: string) => ProfilePackage | undefined) | undefined;
  readonly registries?: RegistryNotebook | undefined;
  readonly profileDir?: string | null | undefined;
  readonly installAnchor?: string | null | undefined;
  readonly ledger?: PluginLedger | undefined;
  readonly references?: (() => PluginReferences) | undefined;
  readonly dshHome?: (() => string) | undefined;
  readonly profileName?: (() => string | null) | undefined;
  readonly bundles?: BundleManager | undefined;
  readonly selfUpdate?: import('@dsh-workbench/shared/host-internal/adapters').SelfUpdateRequest extends never ? never : ((request: import('@dsh-workbench/shared/host-internal/adapters').SelfUpdateRequest, onError: (message: string) => void) => import('@dsh-workbench/shared/host-internal/adapters').SelfUpdateStart) | undefined;
  readonly readPrereleaseChannels?: PrereleaseChannelsOf;
  readonly reconcile?: ((rows: readonly string[]) => Promise<ProfileReload>) | undefined;
  readonly runMigration?: WorkbenchFollowUpDeps['runMigration'];
  readonly isReleased?: ((unit: string) => boolean) | undefined;
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
  readonly onInstalled?: ((unit: string) => void) | undefined;
  readonly onUninstalled?: ((unit: string) => void) | undefined;
  readonly installRelease?: ((need: import('@dsh-workbench/shared/host-internal/base').BinNeed, version?: string) => Promise<string>) | undefined;
  readonly removeReleaseBin?: ((name: string) => Promise<boolean>) | undefined;
  readonly runLog?: import('@/shared/api/host/diag/run-log').RunLogStore | undefined;
  readonly run?: InstallRunner['run'];
  readonly runAll?: InstallRunner['runAll'];
  readonly outputOf?: (() => string) | undefined;
  readonly buildApproval?: MarketApprovalBuild['buildApproval'] | undefined;
  readonly beforeLib?: (() => void) | undefined;
  readonly afterLib?: (() => void) | undefined;
}

const FALLBACK_SUPPLY = {
  env: {},
  modules: {
    buildPolicyDirs: () => [],
    beforeLibInstall: () => {},
    afterLibInstall: () => {},
    isolatedRoot: () => '',
  },
} as unknown as SupplyPort;

export function marketRuntimeOf(options: MarketRuntimeFixtureOptions = {}): MarketWriteRuntime {
  const built = createMarketWriteRuntime({
    profileSupply: {
      command: options.command ?? 'opencli',
      supply: options.supply ?? FALLBACK_SUPPLY,
      manifests: options.manifests ?? [],
      manifestsNow: options.manifestsNow,
      probe: options.probe,
      seam: options.seam,
      installed: options.installed,
      modules: options.modules as (() => readonly ProfileModule[]) | undefined,
      workbench: options.workbench,
      registries: options.registries,
      profileDir: options.profileDir,
      installAnchor: options.installAnchor,
      ledger: options.ledger,
      references: options.references,
      dshHome: options.dshHome,
      profileName: options.profileName,
      bundles: options.bundles,
      selfUpdate: options.selfUpdate,
      reconcile: options.reconcile,
      runMigration: options.runMigration,
      isReleased: options.isReleased,
      readPrereleaseChannels: options.readPrereleaseChannels ?? (() => []),
    },
    ports: {
      installRelease: options.installRelease,
      removeReleaseBin: options.removeReleaseBin,
      runLog: options.runLog,
    },
    logging: {
      logger: options.logger,
      onInstalled: options.onInstalled,
      onUninstalled: options.onUninstalled,
    },
  });
  if (
    options.run === undefined &&
    options.runAll === undefined &&
    options.outputOf === undefined &&
    options.buildApproval === undefined &&
    options.beforeLib === undefined &&
    options.afterLib === undefined
  ) {
    return built;
  }
  return {
    ...built,
    installPorts: {
      ...built.installPorts,
      ...(options.run === undefined ? {} : { run: options.run }),
      ...(options.runAll === undefined ? {} : { runAll: options.runAll }),
      ...(options.outputOf === undefined ? {} : { outputOf: options.outputOf }),
    },
    approvalBuild: {
      ...built.approvalBuild,
      ...(options.buildApproval === undefined ? {} : { buildApproval: options.buildApproval }),
      ...(options.beforeLib === undefined ? {} : { beforeLib: options.beforeLib }),
      ...(options.afterLib === undefined ? {} : { afterLib: options.afterLib }),
    },
  };
}

import {
  installRouted as installRoutedOf,
  replaceRouted as replaceRoutedOf,
} from '../model/market-routes/market-route';
import type { MarketRoutePorts, SyncRowsSnapshot } from '../model/market-routes/route-call';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { BundleInstallOptions, BundleInstallOutcome, BundleSupply, SupplyInstallOptions } from '../model/market-transaction/market-types';

export interface LegacyRouteDeps extends MarketRuntimeFixtureOptions {
  readonly spec: string;
  readonly manager: BundleManager;
  readonly options?: BundleInstallOptions | undefined;
  readonly registry?: string | undefined;
  readonly pkgHint?: string | undefined;
  readonly supplyAfter: (
    module: InstalledModule,
    change: BundleChange,
    options?: SupplyInstallOptions,
  ) => Promise<BundleSupply>;
  readonly rememberSource: (
    manager: BundleManager,
    pkg: string,
    registry: string | undefined,
    version?: string | undefined,
  ) => Promise<void>;
  readonly remove?: ((pkg: string) => Promise<BundleChange>) | undefined;
  readonly syncRows?: (() => SyncRowsSnapshot | undefined) | undefined;
}

function routePortsOf(deps: LegacyRouteDeps): MarketRoutePorts {
  return {
    runtime: marketRuntimeOf(deps),
    manager: deps.manager,
    syncRows: deps.syncRows ?? (() => undefined),
    supplyAfter: deps.supplyAfter,
    rememberSource: deps.rememberSource,
    remove:
      deps.remove ??
      (async (pkg) => ({
        application: 'failed',
        stage: 'remove',
        changed: false,
        target: pkg,
        errorCode: 'remove-unsupported',
      })),
  };
}

export function installRouted(deps: LegacyRouteDeps): Promise<BundleInstallOutcome> {
  return installRoutedOf(routePortsOf(deps), {
    spec: deps.spec,
    options: deps.options,
    registry: deps.registry,
    pkgHint: deps.pkgHint,
  });
}

export function replaceRouted(
  deps: LegacyRouteDeps,
  spec: string = deps.spec,
  options?: BundleInstallOptions,
): Promise<BundleInstallOutcome> {
  return replaceRoutedOf(routePortsOf(deps), spec, options ?? deps.options);
}
