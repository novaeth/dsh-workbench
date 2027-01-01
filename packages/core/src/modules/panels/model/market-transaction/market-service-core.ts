import type { Need, UnitManifest } from '@dsh-workbench/shared';
import { readDeclaration, type BinNeed, type LibNeed, type UnitCapability } from '@dsh-workbench/shared/host-internal/base';
import { affectedUnitsOf } from '../policy/panels-policy';
import type {
  BundleManager,
  InstalledModule,
  ProfileModule,
  ProfilePackage,
  RegistryNotebook,
  SelfUpdateRequest,
  SelfUpdateStart,
  SupplyPort,
} from '@dsh-workbench/shared/host-internal/adapters';
import type { ProfileReload } from '@dsh-workbench/shared/host-internal/profile';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { createMarketEntries, declaredNeedsOf, looseEntryOf, type CapabilityProbe } from './market-entry';
import { approvalDirsOf, type BuildApproval } from './market-pending-builds';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import type { RunLogStore } from '@/shared/api/host/diag/run-log';
import { createInstallRunner, type InstallRunner } from './market-install-run';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { createNeedsRun } from './market-needs-run';
import { createEnvDropper, type EnvDropper } from './market-env';
import { createSupplyAfter } from './market-install-finish';
import { sourceProblemText } from './market-dependency';
import type { WorkbenchFollowUpDeps } from './market-workbench-update';
import type { PluginReferences } from '../publish/plugin-actions';
import type { PluginLedger } from '../publish/plugin-ledger';
import type { MarketAction, MarketEntry } from './market-types';

export interface MarketServiceOptions {
  manifests: readonly UnitManifest[];
  manifestsNow?: (() => readonly UnitManifest[]) | undefined;
  probe?: UnitMountDeps['probe'];
  seam?: Seam | undefined;
  command: string;
  onInstalled?: (unit: string) => void;
  onUninstalled?: (unit: string) => void;
  isReleased?: (unit: string) => boolean;
  bundles?: BundleManager | undefined;
  installed?: ((pkg: string) => InstalledModule) | undefined;
  modules?: (() => readonly ProfileModule[]) | undefined;
  workbench?: ((pkg: string) => ProfilePackage | undefined) | undefined;
  registries?: RegistryNotebook | undefined;
  profileDir?: string | null | undefined;
  installAnchor?: string | null | undefined;
  ledger?: PluginLedger | undefined;
  references?: (() => PluginReferences) | undefined;
  dshHome?: (() => string) | undefined;
  profileName?: (() => string | null) | undefined;
  selfUpdate?: ((request: SelfUpdateRequest, onError: (message: string) => void) => SelfUpdateStart) | undefined;
  readPrereleaseChannels: PrereleaseChannelsOf;
  reconcile?: ((rows: readonly string[]) => Promise<ProfileReload>) | undefined;
  runMigration?: WorkbenchFollowUpDeps['runMigration'];
  logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
  supply: SupplyPort;
  installRelease?: ((need: BinNeed) => Promise<string>) | undefined;
  removeReleaseBin?: ((name: string) => Promise<boolean>) | undefined;
  runLog?: RunLogStore | undefined;
}

export interface MarketCore {
  readonly command: string;
  readonly supply: SupplyPort;
  readonly catalog: () => readonly UnitManifest[];
  readonly capabilityOf: CapabilityProbe;
  readonly entryOf: (unit: string, force?: boolean) => Promise<MarketEntry>;
  readonly looseEntry: (
    unit: string,
    capability?: UnitCapability,
    declared?: readonly Need[] | undefined,
  ) => Promise<MarketEntry>;
  readonly manifestOf: (unit: string) => UnitManifest | undefined;
  readonly requireKnown: (unit: string) => UnitManifest | undefined;
  readonly declaredNeeds: (unit: string) => readonly Need[] | undefined;
  readonly needsDeclaredBy: (pkg: string) => readonly Need[] | undefined;
  readonly probeSharing: (request: {
    readonly action: MarketAction;
    readonly unit?: string;
    readonly id?: string;
  }) => Promise<void>;
  readonly run: InstallRunner['run'];
  readonly runAll: InstallRunner['runAll'];
  readonly outputOf: () => string;
  readonly needsRun: ReturnType<typeof createNeedsRun>;
  readonly buildApproval: BuildApproval;
  readonly envDropper: EnvDropper;
  readonly supplyAfter: ReturnType<typeof createSupplyAfter>;
  readonly requireBundles: () => BundleManager;
}

export function createMarketCore(options: MarketServiceOptions): MarketCore {
  const { command, supply } = options;
  const {
    manifests,
    manifestsNow,
    probe,
    seam,
    logger,
    onInstalled,
    isReleased,
    bundles,
    modules,
    profileDir,
    ledger,
    references,
    installRelease,
    removeReleaseBin,
  } = options;
  const catalog = (): readonly UnitManifest[] => manifestsNow?.() ?? manifests;
  const buildApproval = approvalDirsOf(profileDir, supply.modules.buildPolicyDirs?.() ?? []);
  const { capabilityOf, requireEntry, entryOf } = createMarketEntries({
    catalog,
    ...(probe === undefined ? {} : { probe }),
  });
  const { run, runAll, outputOf } = createInstallRunner({ seam, supply: supply.modules, runLog: options.runLog });
  const manifestOf = (unit: string): UnitManifest | undefined =>
    catalog().find((item) => item.id === unit);
  const requireKnown = (unit: string): UnitManifest | undefined => {
    const manifest = manifestOf(unit);
    if (manifest !== undefined) return manifest;
    if ((modules?.() ?? []).some((item) => item.unit === unit)) return undefined;
    return requireEntry(unit);
  };
  const declarationAt = (pkg: string): unknown =>
    profileDir === undefined || profileDir === null
      ? undefined
      : supply.modules.installedRoster(profileDir).packageOf(pkg).declaration;
  const needsDeclaredBy = (pkg: string): readonly Need[] | undefined =>
    profileDir === undefined || profileDir === null
      ? undefined
      : readDeclaration(pkg, declarationAt(pkg)).manifest?.needs;
  const declaredNeeds = (unit: string): readonly Need[] | undefined =>
    declaredNeedsOf(unit, {
      manifests: catalog,
      modules,
      profileDir,
      declarationOf: (_dir, pkg) => declarationAt(pkg),
    });
  const looseEntry = (
    unit: string,
    capability?: UnitCapability,
    declared?: readonly Need[] | undefined,
  ): Promise<MarketEntry> =>
    looseEntryOf(unit, {
      manifests: catalog,
      needsOf: declared === undefined ? declaredNeeds : () => declared,
      capabilityOf,
      ...(capability === undefined ? {} : { capability }),
    });
  async function probeSharing(request: {
    readonly action: MarketAction;
    readonly unit?: string;
    readonly id?: string;
  }): Promise<void> {
    for (const unit of affectedUnitsOf(catalog(), request)) await capabilityOf(unit, true);
  }
  const needsRun = createNeedsRun({
    requireKnown,
    capabilityOf,
    looseEntry,
    probeSharing,
    installRelease,
    buildApproval,
    pluginUpdatePlan: (plugin) =>
      supply.env.resolvePluginSource(undefined, process.env, { command, plugin, mode: 'update' }),
    run,
    runAll,
    beforeLib: () => supply.modules.beforeLibInstall(),
    afterLib: () => supply.modules.afterLibInstall(),
    onInstalled,
    ...(logger === undefined ? {} : { logger }),
  });
  const envDropper = createEnvDropper({
    catalog,
    ...(isReleased === undefined ? {} : { isReleased }),
    ...(ledger === undefined ? {} : { ledger }),
    ...(references === undefined ? {} : { references }),
    run,
    removePlugin: async (need) => {
      const plan = supply.env.resolvePluginSource(need.sources?.[0], process.env, {
        command,
        plugin: need.name,
        mode: 'remove',
        ...(need.sources === undefined ? {} : { sources: need.sources }),
      });
      if (!plan.ok) throw new Error(sourceProblemText(plan.problem, plan.env));
      await runAll(plan.steps);
    },
    libUninstallCommand: (need) => supply.env.libUninstallCommand({ need: need as LibNeed }),
    ...(removeReleaseBin === undefined ? {} : { removeReleaseBin }),
    beforeLibCommand: () => supply.modules.beforeLibInstall(),
    afterLibCommand: () => supply.modules.afterLibInstall(),
    ...(logger === undefined ? {} : { logger }),
  });
  const supplyAfter = createSupplyAfter({
    declaredNeeds,
    declaredOnDisk: needsDeclaredBy,
    install: (unit, installOptions, declared) =>
      needsRun.install(unit, declared ?? declaredNeeds(unit), installOptions),
  });
  const requireBundles = (): BundleManager => {
    if (bundles === undefined) throw new Error('这份工作台配置中没有插件管理器，无法安装模块包。');
    return bundles;
  };
  return {
    command,
    supply,
    catalog,
    capabilityOf,
    entryOf,
    looseEntry,
    manifestOf,
    requireKnown,
    declaredNeeds,
    needsDeclaredBy,
    probeSharing,
    run,
    runAll,
    outputOf,
    needsRun,
    buildApproval,
    envDropper,
    supplyAfter,
    requireBundles,
  };
}
