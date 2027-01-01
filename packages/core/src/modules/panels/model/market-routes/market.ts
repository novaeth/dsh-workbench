import type { MarketService } from '../market-transaction/market-types';
import { createMarketCore } from '../market-transaction/market-service-core';
import { createMarketBundles } from '../market-transaction/market-service-bundles';
import { createMarketUnits } from '../market-transaction/market-service-domains';
import { createMarketPlugins } from '../market-transaction/market-service-domains';
import { createMarketWorkbench } from '../market-transaction/market-service-domains';
import type { MarketWriteRuntime } from '../market-transaction/market-runtime';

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

export function createMarketService(runtime: MarketWriteRuntime): MarketService {
  const core = createMarketCore(runtime);
  const plugins = createMarketPlugins(core, runtime);
  const bundles = createMarketBundles(core, runtime, {
    updateUnit: (unit, installOptions) => units.update(unit, installOptions),
    sweepPlugins: plugins.sweep,
  });
  const units = createMarketUnits(core, runtime, {
    removeBundle: (pkg, removeOptions) => bundles.removeBundle(pkg, removeOptions),
    sweepPlugins: plugins.sweep,
  });
  const workbench = createMarketWorkbench(core, runtime);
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
