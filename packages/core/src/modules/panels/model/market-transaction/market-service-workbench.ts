import { optionalOf } from '@dsh-workbench/shared/host-internal/base';
import { dshVersionIn, runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import { managerResolvedRegistryOf } from '@/shared/api/host/market/effective-registry';
import { createWorkbenchFollowUps } from './market-follow-up';
import { approveBuildsOrProblem } from './market-pending-builds';
import { updateWorkbenchOnce } from './market-workbench-update';
import type { MarketService } from './market-types';
import type { MarketCore, MarketServiceOptions } from './market-service-core';

export type MarketWorkbenchDeps = Pick<
  MarketServiceOptions,
  | 'profileDir'
  | 'installAnchor'
  | 'workbench'
  | 'seam'
  | 'installed'
  | 'dshHome'
  | 'profileName'
  | 'bundles'
  | 'selfUpdate'
  | 'readPrereleaseChannels'
  | 'runMigration'
  | 'logger'
>;

export function createMarketWorkbench(
  core: MarketCore,
  deps: MarketWorkbenchDeps,
): Pick<MarketService, 'updateWorkbench' | 'migrateWorkbench' | 'dismissFollowUp'> {
  const {
    profileDir,
    installAnchor,
    workbench,
    seam,
    installed,
    dshHome,
    profileName,
    bundles,
    selfUpdate,
    readPrereleaseChannels,
    runMigration,
    logger,
  } = deps;
  const followUps = createWorkbenchFollowUps({
    dshHome,
    profileName,
    workbench,
    ...(seam === undefined ? {} : { seam }),
    ...(runMigration === undefined ? {} : { runMigration }),
  });

  return {
    async updateWorkbench(pkg, installOptions) {
      const dirs = [profileDir, ...(core.supply.modules.buildPolicyDirs?.() ?? [])];
      const problem = approveBuildsOrProblem(installOptions?.approvedBuilds, dirs);
      if (problem !== undefined) throw new Error(problem);
      return updateWorkbenchOnce({
        supply: core.supply,
        asked: pkg,
        profileDir,
        ...optionalOf('workbench', workbench),
        ...optionalOf('seam', seam),
        ...optionalOf('installed', installed),
        ...optionalOf('dshHome', dshHome),
        ...optionalOf('profileName', profileName),
        ...optionalOf('manager', bundles),
        profileRegistry: () => managerResolvedRegistryOf(core.requireBundles()),
        ...(selfUpdate === undefined ? {} : { selfUpdate }),
        readPrereleaseChannels,
        running: runningVersionOf(import.meta.url),
        dshVersion: () => dshVersionIn(installAnchor),
        ...(logger === undefined ? {} : { logger }),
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
