import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { BundleManager } from '@dsh-workbench/shared/host-internal/adapters';
import { marketPackageNameOf } from '@dsh-workbench/shared/host-internal/supply';
import { needsOf as needsOfManifest } from '@dsh-workbench/shared/host-internal/unit';
import { hasModuleRow, isEffectiveApplication } from '@dsh-workbench/shared/host-internal/profile';
import { effectiveRegistryOf, managerDefaultRegistryOf } from '@/shared/api/host/market/effective-registry';
import { syncModuleRows } from '@/shared/api/host/module/module-rows-sync';
import { noteInstalled } from './market-install-finish';
import { createInstallControl } from './market-install-run';
import { rememberInstalledSource, type RegistryFixDeps } from './market-remove';
import { createMarketRemoveQueue, removeDshBundle, removeWorkbenchModule } from './market-remove';
import type {
  BundleInstallOptions,
  BundleInstallOutcome,
  MarketEntry,
  MarketService,
  SupplyInstallOptions,
} from './market-types';
import { updateModuleBundle } from './market-update-bundle';
import type { PluginActions } from '../publish/plugin-actions';
import { installRouted, replaceRouted, type MarketRoutePorts, type SyncRowsSnapshot } from '../market-routes/market-route';
import type { MarketCore } from './market-service-core';
import type { MarketWriteRuntime } from './market-runtime';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

interface MarketBundleActions {
  readonly updateUnit: (unit: string, options?: SupplyInstallOptions) => Promise<MarketEntry>;
  readonly sweepPlugins: PluginActions['sweep'];
}

export function createMarketBundles(
  core: MarketCore,
  runtime: MarketWriteRuntime,
  actions: MarketBundleActions,
): Pick<MarketService, 'installBundle' | 'replaceBundle' | 'removeBundle' | 'cancelInstall' | 'updateBundle'> {
  const coreApi = core;
  const {
    catalog,
    capabilityOf,
    declaredNeeds,
    needsDeclaredBy,
    needsRun,
    envDropper,
    requireBundles,
  } = coreApi;
  const { profileSupply, installPorts, logging } = runtime;
  const {
    modules,
    installed,
    registries,
    profileDir,
    reconcile,
  } = profileSupply;
  const { runAll } = installPorts;
  const { onInstalled, onUninstalled, logger } = logging;
  const { updateUnit, sweepPlugins } = actions;
  const installControl = createInstallControl();
  const removeQueue = createMarketRemoveQueue();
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
    removeDshBundle({ manager, pkg, profileDir, registryFix, queue: removeQueue, ...(logger === undefined ? {} : { logger }) });
  const routePortsOf = (manager: BundleManager): MarketRoutePorts => ({
    runtime,
    manager,
    syncRows,
    supplyAfter: core.supplyAfter,
    rememberSource: (installedManager, pkg, registry, version) =>
      rememberInstalledSource(registryFix, installedManager, pkg, registry, version),
    remove: (pkg) => removeAt(manager, pkg),
  });

  async function runBundleRoute(
    mode: 'install' | 'replace',
    spec: string,
    options?: BundleInstallOptions,
  ): Promise<BundleInstallOutcome> {
    hostLogOf(logger).info(`${mode === 'install' ? '安装' : '替换'}组合包：${spec}`);
    const manager = requireBundles();
    const pkg = marketPackageNameOf(spec);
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
      const ports = routePortsOf(manager);
      const outcome =
        mode === 'install'
          ? await installRouted(ports, {
              spec,
              ...(watched === undefined ? {} : { options: watched }),
              ...(registry === undefined ? {} : { registry }),
            })
          : await replaceRouted(ports, spec, {
              ...(watched === undefined ? {} : watched),
              ...(registry === undefined ? {} : { registry }),
            });
      noteInstalled(outcome, { onInstalled, logger });
      hostLogOf(logger).info(`组合包${mode === 'install' ? '装完' : '替换完'}：application=${outcome.change.application} kind=${outcome.module.kind} pkg=${outcome.module.pkg}`,
      );
      return outcome;
    } finally {
      installControl.release(options?.requestId);
    }
  }

  async function installByRoute(spec: string, options?: BundleInstallOptions): Promise<BundleInstallOutcome> {
    return runBundleRoute('install', spec, options);
  }

  return {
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
      await sweepPlugins((plugin) => envDropper.usersOf(plugin, unit, roster));
      onUninstalled?.(unit);
      return { change, keptFor, unit };
    },

    async cancelInstall(requestId) {
      return installControl.cancel(requestId) ?? requireBundles().cancel(requestId);
    },

    async updateBundle(unit, options) {
      const manager = requireBundles();
      const outcome = await updateModuleBundle(unit, runtime, {
        manager,
        routePorts: routePortsOf(manager),
        ...(options?.approvedBuilds === undefined ? {} : { approvedBuilds: options.approvedBuilds }),
        ...(options?.report === undefined ? {} : { report: options.report }),
        declaredOnDisk: needsDeclaredBy,
        sweep: async () => {
          await sweepPlugins((plugin) => envDropper.usersOf(plugin, undefined, catalog()));
        },
        refreshSupply: async (id, declared) => {
          await needsRun.update(id, declared ?? declaredNeeds(id));
        },
      });
      if (outcome !== null) return { kind: 'bundle' as const, outcome };
      const known = catalog().some((item) => item.id === unit);
      return known
        ? { kind: 'module' as const, entry: await updateUnit(unit, options) }
        : { kind: 'module' as const };
    },
  };
}
