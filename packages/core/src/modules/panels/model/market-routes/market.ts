import { basename } from 'node:path';
import type { Need, UnitManifest } from '@dsh-workbench/shared';
import { optionalOf, needsOf as needsOfManifest, readDeclaration } from '@dsh-workbench/shared/host-internal/base';
import { splitNpmSpec } from '@dsh-workbench/shared/host-internal/data';
import { isEffectiveApplication, hasModuleRow } from '@dsh-workbench/shared/host-internal/profile';
import { dshVersionIn, runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import { marketSpecPackage, userRegistryOf } from '@dsh-workbench/shared/host-internal/supply';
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
import type { BinNeed, LibNeed, UnitCapability } from '@dsh-workbench/shared/host-internal/base';
import type { ProfileReload } from '@dsh-workbench/shared/host-internal/profile';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import type { RunLogStore } from '@/shared/api/host/diag/run-log';
import { createInstallControl, createInstallRunner } from '../market-transaction/market-install-run';
import { updateDependency } from '../market-transaction/market-bin-update';
import { findDependency, sharedDependencies, sourceProblemText } from '../market-transaction/market-dependency';
import { affectedUnitsOf } from '../policy/panels-policy';
import type { DependencyTarget, SharedDependency } from '../market-transaction/market-dependency';
import { installRouted, replaceRouted, type ReplaceBundleDeps } from './market-route';
import { updateModuleBundle } from '../market-transaction/market-update-bundle';
import { removeDshBundle, removeWorkbenchModule } from '../market-transaction/market-remove';
import type { SyncRowsSnapshot } from './market-route';
import { createMarketEntries, declaredNeedsOf, looseEntryOf } from '../market-transaction/market-entry';
import { updateWorkbenchOnce } from '../market-transaction/market-workbench-update';
import { effectiveRegistryOf, managerDefaultRegistryOf, managerResolvedRegistryOf } from '@/shared/api/host/market/effective-registry';
import { createWorkbenchFollowUps, type WorkbenchFollowUpDeps } from '../market-transaction/market-follow-up';
import { createEnvDropper } from '../market-transaction/market-env';
import type { RegistryFixDeps } from '../market-transaction/market-registry';
import { rememberInstalledSource } from '../market-transaction/market-registry';
import { createPluginActions, type PluginReferences } from '../publish/plugin-actions';
import { noteInstalled } from '../market-transaction/market-adopt';
import { approveBuildsOrProblem } from '../market-transaction/market-pending-builds';
import { createSupplyAfter } from '../market-transaction/market-supply-after';
import { syncModuleRows } from '@/shared/api/host/module/module-rows-sync';
import { createNeedsRun } from '../market-transaction/market-needs-run';
import type { PluginLedger } from '../publish/plugin-ledger';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import type {
  BundleInstallOptions,
  BundleInstallOutcome,
  MarketAction,
  MarketEntry,
  MarketService,
  SupplyInstallOptions,
} from '../market-transaction/market-types';
export type { SharedDependency } from '../market-transaction/market-dependency';
export type {
  BundleInstallOptions,
  BundleInstallOutcome,
  BundleRemoveOutcome,
  BundleSupply,
  MarketAction,
  MarketEntry,
  MarketService,
  UninstallResult,
} from '../market-transaction/market-types';

export function createMarketService(options: {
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
}): MarketService {
  const { command, supply } = options;
  const {
    manifests,
    manifestsNow,
    probe,
    seam,
    logger,
    onInstalled,
    onUninstalled,
    isReleased,
    bundles,
    installed,
    modules,
    workbench,
    registries,
    profileDir,
    installAnchor,
    ledger,
    references,
    dshHome,
    profileName,
    readPrereleaseChannels,
    reconcile,
    installRelease,
    removeReleaseBin,
    runLog,
  } = options;
  const catalog = (): readonly UnitManifest[] => manifestsNow?.() ?? manifests;

  const { capabilityOf, requireEntry, entryOf } = createMarketEntries({
    catalog,
    ...(probe === undefined ? {} : { probe }),
  });

  const { run, runAll, outputOf } = createInstallRunner({ seam, supply: supply.modules, runLog });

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
    declaredNeedsOf(unit, { manifests: catalog, modules, profileDir, declarationOf: (_dir, pkg) => declarationAt(pkg) });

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
    buildPolicyDirs: () => supply.modules.buildPolicyDirs?.() ?? [],
    pluginUpdatePlan: (plugin) =>
      supply.env.resolvePluginSource(undefined, process.env, { command, plugin, mode: 'update' }),
    run,
    runAll,
    beforeLib: () => supply.modules.beforeLibInstall(),
    afterLib: () => supply.modules.afterLibInstall(),
    onInstalled,
    ...(logger === undefined ? {} : { logger }),
  });

  async function snapshot(force = false): Promise<{ modules: MarketEntry[]; shared: SharedDependency[] }> {
    const modules = await Promise.all(catalog().map((manifest) => entryOf(manifest.id, force)));
    const capabilities = new Map(modules.map((entry) => [entry.unit, entry.capability]));
    return {
      modules,
      shared: sharedDependencies({
        manifests: catalog(),
        capabilities,
        ...(isReleased === undefined ? {} : { isReleased }),
      }),
    };
  }

  function requireDependency(id: string): DependencyTarget {
    const target = findDependency(catalog(), id, isReleased, supply.modules.pluginPackagePrefix?.());
    if (target === undefined) {
      const known = sharedDependencies({ manifests: catalog(), capabilities: new Map() }).map((item) => item.id);
      throw new Error(`市场里没有这份依赖：${id}（可用的：${known.join(', ') || '（空）'}）`);
    }
    return target;
  }

  function updateDependencyRow(id: string, options?: SupplyInstallOptions): Promise<readonly SharedDependency[]> {
    return updateDependency({
      id, options, catalog, requireDependency, capabilityOf, runAll, installRelease,
      snapshot: async () => (await snapshot()).shared,
      buildPolicyDirs: supply.modules.buildPolicyDirs?.() ?? [],
      reprobe: () => probeSharing({ action: 'update-dependency', id }),
      ...(logger === undefined ? {} : { logger }),
    });
  }

  function requireBundles(): BundleManager {
    if (bundles === undefined) throw new Error('这份工作台配置中没有插件管理器，无法安装模块包。');
    return bundles;
  }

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

  function pluginUsersOf(plugin: string, except?: string): string[] {
    return envDropper.usersOf(plugin, except);
  }

  async function reprobePlugin(pkg: string, name: string | undefined): Promise<void> {
    const keys = name === undefined || name === pkg ? [pkg] : [name, pkg];
    for (const key of keys) {
      const id = `plugin:${key}`;
      if (findDependency(catalog(), id, isReleased) === undefined) continue;
      await probeSharing({ action: 'update-dependency', id });
    }
  }

  const supplyAfter = createSupplyAfter({
    declaredNeeds,
    declaredOnDisk: needsDeclaredBy,
    install: (unit, options, declared) =>
      needsRun.install(unit, declared ?? declaredNeeds(unit), options),
  });

  const registryFix: RegistryFixDeps = {
    ...(registries === undefined ? {} : { registries }),
    ...(profileDir === undefined || profileDir === null ? {} : { profileDir }),
    ...(logger === undefined ? {} : { logger }),
  };

  const syncRows = (): SyncRowsSnapshot | undefined => {
    if (profileDir === undefined || profileDir === null) return undefined;
    return syncModuleRows({ profileDir, modules: modules?.() ?? [] });
  };

  const removeAt = (manager: BundleManager, pkg: string): Promise<BundleChange> =>
    removeDshBundle({ manager, pkg, profileDir, registryFix, ...(logger === undefined ? {} : { logger }) });

  const routeDeps = (manager: BundleManager): ReplaceBundleDeps => ({
    manager,
    command,
    supply,
    runAll,
    outputOf,
    profileDir,
    syncRows,
    supplyAfter,
    reconcile,
    rememberSource: (installedManager, pkg, registry, version) =>
      rememberInstalledSource(registryFix, installedManager, pkg, registry, version),
    remove: (pkg) => removeAt(manager, pkg),
    ...(seam === undefined ? {} : { seam }),
    ...(installed === undefined ? {} : { installed }),
    ...(ledger === undefined ? {} : { ledger }),
    ...(logger === undefined ? {} : { logger }),
  });

  const plugins = createPluginActions({
    ...(ledger === undefined ? {} : { ledger }),
    ...(seam === undefined ? {} : { seam }),
    command,
    runAll,
    claimedBy: (plugin) => pluginUsersOf(plugin),
    ...(references === undefined ? {} : { references }),
    readPrereleaseChannels,
    ...(logger === undefined ? {} : { logger }),
    readRegistry: (pkg) =>
      profileDir === undefined || profileDir === null ? undefined : userRegistryOf(profileDir, pkg),
    supply,
  });

  const installControl = createInstallControl();

  async function runBundleRoute(
    mode: 'install' | 'replace',
    spec: string,
    options?: BundleInstallOptions,
  ): Promise<BundleInstallOutcome> {
    logger?.info?.(`[dsh-workbench] ${mode === 'install' ? '安装' : '替换'}组合包：${spec}`);
    const manager = requireBundles();
    const pkg = marketSpecPackage(spec) ?? splitNpmSpec(spec)?.name ?? '';
    let installedForRegistry: { readonly registry?: string | undefined } | undefined;
    if (pkg !== '') {
      if (mode === 'install') {
        installedForRegistry = (modules?.() ?? []).find((one) => one.pkg === pkg);
      } else {
        const found = installed?.(pkg);
        installedForRegistry = found?.kind === 'module' ? found : undefined;
      }
    }
    const registry = await effectiveRegistryOf({
      explicit: options?.registry,
      pkg,
      profileDir,
      installed: installedForRegistry,
      managerDefault: managerDefaultRegistryOf(manager),
    });
    const watched = installControl.attach(options?.requestId, options);
    try {
      const deps = routeDeps(manager);
      const outcome =
        mode === 'install'
          ? await installRouted({
              ...deps,
              spec,
              ...(watched === undefined ? {} : { options: watched }),
              ...(registry === undefined ? {} : { registry }),
            })
          : await replaceRouted(deps, spec, {
              ...(watched === undefined ? {} : watched),
              ...(registry === undefined ? {} : { registry }),
            });
      noteInstalled(outcome, { onInstalled, logger });
      logger?.info?.(
        `[dsh-workbench] 组合包${mode === 'install' ? '装完' : '替换完'}：application=${outcome.change.application} kind=${outcome.module.kind} pkg=${outcome.module.pkg}`,
      );
      return outcome;
    } finally {
      installControl.release(options?.requestId);
    }
  }

  async function installByRoute(spec: string, options?: BundleInstallOptions): Promise<BundleInstallOutcome> {
    return runBundleRoute('install', spec, options);
  }

  const service: MarketService = {
    async list() {
      return snapshot();
    },

    async install(unit, options) {
      return needsRun.install(unit, declaredNeeds(unit), options);
    },

    async update(unit, options) {
      return needsRun.update(unit, declaredNeeds(unit), options);
    },

    async uninstall(unit, options) {
      requireKnown(unit);
      const manifest = manifestOf(unit);
      const pkg = (modules?.() ?? []).find((item) => item.unit === unit)?.pkg;
      if (pkg !== undefined) {
        const entry = await looseEntry(unit);
        const { change, keptFor } = await service.removeBundle(pkg, options);
        const released = change.application === 'applied';
        return {
          entry: released ? { ...entry, capability: { ...entry.capability, released: true } } : entry,
          keptFor,
          change,
        };
      }
      const before = await capabilityOf(unit, true);
      const keptFor = await envDropper.drop(unit, manifest === undefined ? [] : needsOfManifest(manifest), before);
      await plugins.sweep();
      await probeSharing({ action: 'uninstall', unit });
      const entry = await looseEntry(unit);
      onUninstalled?.(unit);
      return {
        entry: { ...entry, capability: { ...entry.capability, released: true } },
        keptFor,
      };
    },

    async installBundle(spec, options) {
      return installByRoute(spec, options);
    },

    async replaceBundle(spec, options) {
      return runBundleRoute('replace', spec, options);
    },

    async removeBundle(pkg, options) {
      const manager = requireBundles();
      const module = installed?.(pkg) ?? { kind: 'unknown', pkg };
      const unit = module.kind === 'module' ? module.unit : undefined;
      const roster = catalog();
      const manifest = unit === undefined ? undefined : roster.find((item) => item.id === unit);
      const before = unit === undefined ? undefined : await capabilityOf(unit, true);
      const rowModule =
        profileDir !== undefined && profileDir !== null && module.kind === 'module' && hasModuleRow(profileDir, pkg);
      const change = rowModule
        ? await removeWorkbenchModule({
            profileDir,
            pkg,
            runAll,
            syncRows,
            ...(options?.report === undefined ? {} : { report: options.report }),
            ...(reconcile === undefined ? {} : { reconcile }),
            ...(logger === undefined ? {} : { logger }),
          })
        : await removeAt(manager, pkg);
      const unitOf = unit === undefined ? {} : { unit };
      if (!isEffectiveApplication(change.application)) {
        return { change, keptFor: [], ...unitOf };
      }
      if (unit === undefined) return { change, keptFor: [] };
      const keptFor =
        manifest === undefined || before === undefined
          ? []
          : await envDropper.drop(unit, needsOfManifest(manifest), before, roster);
      await plugins.sweep((plugin) => envDropper.usersOf(plugin, unit, roster));
      onUninstalled?.(unit);
      return { change, keptFor, unit };
    },

    async cancelInstall(requestId) {
      return installControl.cancel(requestId) ?? requireBundles().cancel(requestId);
    },

    async updateBundle(unit, options) {
      const manager = requireBundles();
      const home = dshHome?.();
      const profile = profileName?.() ?? (profileDir === undefined || profileDir === null ? undefined : basename(profileDir));
      const outcome = await updateModuleBundle(unit, {
        supply,
        modules,
        installed,
        seam,
        manager,
        ...(profile === undefined ? {} : { profile, profileName: profile }),
        ...(profileDir === undefined || profileDir === null ? {} : { profileDir }),
        ...(home === undefined ? {} : { dshHome: home }),
        readPrereleaseChannels,
        ...(options?.approvedBuilds === undefined ? {} : { approvedBuilds: options.approvedBuilds }),
        buildPolicyDirs: supply.modules.buildPolicyDirs?.() ?? [],
        routeDeps: routeDeps(manager),
        ...(options?.report === undefined ? {} : { report: options.report }),
        declaredOnDisk: needsDeclaredBy,
        sweep: async () => {
          await plugins.sweep((plugin) => envDropper.usersOf(plugin, undefined, catalog()));
        },
        refreshSupply: async (id, declared) => {
          await needsRun.update(id, declared ?? declaredNeeds(id));
        },
        ...(logger === undefined ? {} : { logger }),
      });
      if (outcome !== null) return { kind: 'bundle' as const, outcome };
      const known = catalog().some((item) => item.id === unit);
      return known
        ? { kind: 'module' as const, entry: await service.update(unit, options) }
        : { kind: 'module' as const };
    },
    async updateWorkbench(pkg, installOptions) {
      const dirs = [profileDir, ...(supply.modules.buildPolicyDirs?.() ?? [])];
      const problem = approveBuildsOrProblem(installOptions?.approvedBuilds, dirs);
      if (problem !== undefined) throw new Error(problem);
      return updateWorkbenchOnce({
        supply,
        asked: pkg,
        profileDir,
        ...optionalOf('workbench', workbench),
        ...optionalOf('seam', seam),
        ...optionalOf('installed', installed),
        ...optionalOf('dshHome', dshHome),
        ...optionalOf('profileName', profileName),
        ...optionalOf('manager', bundles),
        profileRegistry: () => managerResolvedRegistryOf(requireBundles()),
        ...(options.selfUpdate === undefined ? {} : { selfUpdate: options.selfUpdate }),
        readPrereleaseChannels,
        running: runningVersionOf(import.meta.url),
        dshVersion: () => dshVersionIn(installAnchor),
        ...(logger === undefined ? {} : { logger }),
      });
    },

    async updatePlugin(pkg, options) {
      const outcome = await plugins.update(pkg, options);
      await reprobePlugin(pkg, outcome.name);
      return outcome;
    },

    async uninstallPlugin(pkg, options) {
      const outcome = await plugins.uninstall(pkg, options);
      await reprobePlugin(pkg, outcome.name);
      return outcome;
    },

    ...createWorkbenchFollowUps({
      dshHome,
      profileName,
      workbench,
      ...(seam === undefined ? {} : { seam }),
      ...(options.runMigration === undefined ? {} : { runMigration: options.runMigration }),
    }),
    updateDependency: updateDependencyRow,
  };
  return service;
}
