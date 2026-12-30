import type { UnitCapability } from '@dsh-workbench/shared/host-internal/base';
import { needsOf as needsOfManifest } from '@dsh-workbench/shared/host-internal/base';
import { updateDependency } from './market-bin-update';
import { findDependency, sharedDependencies } from './market-dependency';
import type { DependencyTarget, SharedDependency } from './market-dependency';
import type {
  BundleRemoveOutcome,
  MarketEntry,
  MarketService,
  SupplyInstallOptions,
} from './market-types';
import type { PluginActions } from '../publish/plugin-actions';
import type { MarketCore, MarketServiceOptions } from './market-service-core';

export interface MarketUnitsDeps extends Pick<
  MarketServiceOptions,
  'modules' | 'onUninstalled' | 'isReleased' | 'installRelease' | 'logger'
> {
  readonly removeBundle: (pkg: string, options?: SupplyInstallOptions) => Promise<BundleRemoveOutcome>;
  readonly sweepPlugins: PluginActions['sweep'];
}

export function createMarketUnits(
  {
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
    runAll,
    supply,
  }: MarketCore,
  {
    installRelease,
    isReleased,
    logger,
    modules,
    onUninstalled,
    removeBundle,
    sweepPlugins,
  }: MarketUnitsDeps,
): Pick<MarketService, 'list' | 'install' | 'update' | 'uninstall' | 'updateDependency'> {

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
      id,
      options,
      catalog,
      requireDependency,
      capabilityOf,
      runAll,
      installRelease,
      snapshot: async () => (await snapshot()).shared,
      buildPolicyDirs: supply.modules.buildPolicyDirs?.() ?? [],
      reprobe: () => probeSharing({ action: 'update-dependency', id }),
      ...(logger === undefined ? {} : { logger }),
    });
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
