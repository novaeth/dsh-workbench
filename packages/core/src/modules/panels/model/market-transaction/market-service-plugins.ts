import { userRegistryOf } from '@dsh-workbench/shared/host-internal/supply';
import { findDependency } from './market-dependency';
import type { MarketService } from './market-types';
import { createPluginActions, type PluginActions } from '../publish/plugin-actions';
import type { MarketCore, MarketServiceOptions } from './market-service-core';

export type MarketPluginsDeps = Pick<
  MarketServiceOptions,
  'ledger' | 'seam' | 'references' | 'readPrereleaseChannels' | 'profileDir' | 'logger' | 'isReleased'
>;

export function createMarketPlugins(
  core: MarketCore,
  deps: MarketPluginsDeps,
): Pick<MarketService, 'updatePlugin' | 'uninstallPlugin'> & { readonly sweep: PluginActions['sweep'] } {
  const { catalog, command, probeSharing, runAll, supply, buildApproval } = core;
  const { ledger, seam, references, readPrereleaseChannels, profileDir, logger, isReleased } = deps;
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
