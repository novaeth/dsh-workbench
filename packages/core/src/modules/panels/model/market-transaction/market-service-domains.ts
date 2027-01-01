import { needsOf as needsOfManifest, type UnitCapability } from '@dsh-workbench/shared/host-internal/unit';
import { dshVersionIn, runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import { userRegistryOf } from '@dsh-workbench/shared/host-internal/supply';
import { managerResolvedRegistryOf } from '@/shared/api/host/market/effective-registry';
import { findDependency, sharedDependencies } from './market-dependency';
import type { DependencyTarget, SharedDependency } from './market-dependency';
import type {
  BundleRemoveOutcome,
  MarketEntry,
  MarketService,
  SupplyInstallOptions,
} from './market-types';
import { createPluginActions, type PluginActions } from '../publish/plugin-actions';
import { approveBuildsOrProblem } from './market-pending-builds';
import { createWorkbenchFollowUps, updateWorkbenchOnce } from './market-workbench-update';
import { updateDependency } from './market-dependency-update';
import type { MarketCore } from './market-service-core';
import type { MarketWriteRuntime } from './market-runtime';

export function createMarketPlugins(
  core: MarketCore,
  runtime: Pick<MarketWriteRuntime, 'profileSupply' | 'logging'>,
): Pick<MarketService, 'updatePlugin' | 'uninstallPlugin'> & { readonly sweep: PluginActions['sweep'] } {
  const { catalog, command, probeSharing, runAll, supply, buildApproval } = core;
  const { ledger, seam, references, readPrereleaseChannels, profileDir, isReleased } = runtime.profileSupply;
  const { logger } = runtime.logging;
  const plugins = createPluginActions({
    ...(ledger === undefined ? {} : { ledger }),
    ...(seam === undefined ? {} : { seam }),
    command,
    runAll,
    claimedBy: (plugin) => core.envDropper.usersOf(plugin),
    ...(references === undefined ? {} : { references }),
    readPrereleaseChannels,
    ...(logger === undefined ? {} : { logger }),
    buildApproval,
    readRegistry: (pkg) =>
      profileDir === undefined || profileDir === null ? undefined : userRegistryOf(profileDir, pkg),
    supply,
  });

  async function reprobePlugin(pkg: string, name: string | undefined): Promise<void> {
    const keys = name === undefined || name === pkg ? [pkg] : [name, pkg];
    for (const key of keys) {
      const id = `plugin:${key}`;
      if (findDependency(catalog(), id, isReleased) === undefined) continue;
      await probeSharing({ action: 'update-dependency', id });
    }
  }

  return {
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

    sweep: plugins.sweep,
  };
}

export function createMarketWorkbench(
  core: MarketCore,
  runtime: Pick<MarketWriteRuntime, 'profileSupply' | 'logging'>,
): Pick<MarketService, 'updateWorkbench' | 'migrateWorkbench' | 'dismissFollowUp'> {
  const {
    installAnchor,
    workbench,
    seam,
    dshHome,
    profileName,
    runMigration,
  } = runtime.profileSupply;
  const followUps = createWorkbenchFollowUps({
    dshHome,
    profileName,
    workbench,
    ...(seam === undefined ? {} : { seam }),
    ...(runMigration === undefined ? {} : { runMigration }),
  });

  return {
    async updateWorkbench(pkg, installOptions) {
      const problem = approveBuildsOrProblem(installOptions?.approvedBuilds, core.buildApproval);
      if (problem !== undefined) throw new Error(problem);
      return updateWorkbenchOnce(runtime, {
        asked: pkg,
        manager: runtime.profileSupply.bundles,
        profileRegistry: () => managerResolvedRegistryOf(core.requireBundles()),
        running: runningVersionOf(import.meta.url),
        dshVersion: () => dshVersionIn(installAnchor),
      });
    },

    migrateWorkbench() {
      return followUps.migrateWorkbench();
    },

    dismissFollowUp(id) {
      return followUps.dismissFollowUp(id);
    },
  };
}

export function createMarketUnits(
  core: MarketCore,
  runtime: Pick<MarketWriteRuntime, 'profileSupply' | 'installPorts' | 'approvalBuild' | 'logging'>,
  actions: {
    readonly removeBundle: (pkg: string, options?: SupplyInstallOptions) => Promise<BundleRemoveOutcome>;
    readonly sweepPlugins: PluginActions['sweep'];
  },
): Pick<MarketService, 'list' | 'install' | 'update' | 'uninstall' | 'updateDependency'> {
  const {
    capabilityOf,
    catalog,
    declaredNeeds,
    entryOf,
    envDropper,
    looseEntry,
    manifestOf,
    needsRun,
    probeSharing,
    requireKnown,
    supply,
  } = core;
  const { isReleased, modules } = runtime.profileSupply;
  const { onUninstalled } = runtime.logging;
  const { removeBundle, sweepPlugins } = actions;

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
    return updateDependency(
      {
        id,
        options,
        catalog,
        requireDependency,
        capabilityOf,
        snapshot: async () => (await snapshot()).shared,
        reprobe: () => probeSharing({ action: 'update-dependency', id }),
      },
      runtime,
    );
  }

  return {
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
        const { change, keptFor } = await removeBundle(pkg, options);
        const released = change.application === 'applied';
        return {
          entry: released ? { ...entry, capability: { ...entry.capability, released: true } } : entry,
          keptFor,
          change,
        };
      }
      const before: UnitCapability = await capabilityOf(unit, true);
      const keptFor = await envDropper.drop(unit, manifest === undefined ? [] : needsOfManifest(manifest), before);
      await sweepPlugins();
      await probeSharing({ action: 'uninstall', unit });
      const entry = await looseEntry(unit);
      onUninstalled?.(unit);
      return {
        entry: { ...entry, capability: { ...entry.capability, released: true } },
        keptFor,
      };
    },

    updateDependency: updateDependencyRow,
  };
}
