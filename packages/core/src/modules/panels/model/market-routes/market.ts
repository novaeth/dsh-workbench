import type { MarketService } from '../market-transaction/market-types';
import type { MarketServiceOptions } from '../market-transaction/market-service-core';
import { createMarketCore } from '../market-transaction/market-service-core';
import { createMarketBundles } from '../market-transaction/market-service-bundles';
import { createMarketUnits } from '../market-transaction/market-service-units';
import { createMarketPlugins } from '../market-transaction/market-service-plugins';
import { createMarketWorkbench } from '../market-transaction/market-service-workbench';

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

export function createMarketService(options: MarketServiceOptions): MarketService {
  const core = createMarketCore(options);
  const plugins = createMarketPlugins(core, options);
  const bundles = createMarketBundles(core, {
    ...options,
    updateUnit: (unit, installOptions) => units.update(unit, installOptions),
    sweepPlugins: plugins.sweep,
  });
  const units = createMarketUnits(core, {
    ...options,
    removeBundle: (pkg, removeOptions) => bundles.removeBundle(pkg, removeOptions),
    sweepPlugins: plugins.sweep,
  });
  const workbench = createMarketWorkbench(core, options);
  const service: MarketService = {
    list: units.list,
    install: units.install,
    update: units.update,
    uninstall: units.uninstall,
    installBundle: bundles.installBundle,
    replaceBundle: bundles.replaceBundle,
    removeBundle: bundles.removeBundle,
    cancelInstall: bundles.cancelInstall,
    updateBundle: bundles.updateBundle,
    updateWorkbench: workbench.updateWorkbench,
    migrateWorkbench: workbench.migrateWorkbench,
    dismissFollowUp: workbench.dismissFollowUp,
    updatePlugin: plugins.updatePlugin,
    uninstallPlugin: plugins.uninstallPlugin,
    updateDependency: units.updateDependency,
  };
  return service;
}
