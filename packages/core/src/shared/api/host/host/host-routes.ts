import type { DshHostContext } from '@dsh-workbench/shared/host';
import { basename } from 'node:path';
import type { FactLog, ProfilePort, RouteTable } from '@dsh-workbench/shared/host';
import { changesHandler, healthHandler, seamOf } from '@dsh-workbench/shared/host';
import type { RuntimeStatus } from '@dsh-workbench/shared/host';
import { DSH_PLUGINS_ROUTE } from '@dsh-workbench/shared/contract/protocol/dsh-plugins';
import { WORKBENCH_SETTINGS_SERVICE, type WorkbenchSettingsStore } from '@/shared/api/host/workbench/workbench-settings';
import {
  bundleInspectHandler,
  bundleRegistriesHandler,
  moduleVersionsHandler,
  packageRegistryProbeHandler,
} from '@/shared/api/host/release/bundle-routes';
import { gitProbeHandler } from '@/shared/api/host/git/git-routes';
import type { GitRunner } from '@/shared/api/host/git/git-process';
import { DIAG_RECORDS_ROUTE, diagRecordsHandler, type DiagRoutesDeps } from '@/shared/api/host/diag/diag-routes';
import {
  BUNDLE_INSPECT_ROUTE,
  BUNDLE_REGISTRIES_ROUTE,
  MODULE_VERSIONS_ROUTE,
  PACKAGE_REGISTRY_PROBE_ROUTE,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { MARKET_GIT_PROBE_ROUTE } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { MarketJournal } from '@/shared/api/host/market/market-journal';
export function createHostRoutes(input: {
  readonly ctx: DshHostContext;
  readonly facts: FactLog;
  readonly runtimes: Readonly<Record<string, RuntimeStatus>>;
  readonly running: string | undefined;
  readonly profile: ProfilePort;
  readonly journal?: (() => MarketJournal | undefined) | undefined;
  readonly diag?: DiagRoutesDeps | undefined;
  readonly runGit?: GitRunner | undefined;
}): RouteTable {
  const { ctx, facts, runtimes, running, profile, diag } = input;
  const prereleaseChannels = (): readonly string[] =>
    (ctx.get(WORKBENCH_SETTINGS_SERVICE) as WorkbenchSettingsStore | undefined)?.read().prereleaseChannels ?? [];
  return {
    health: healthHandler(ctx, runtimes),
    changes: changesHandler(facts),
    [DSH_PLUGINS_ROUTE]: profile.dshPlugins(ctx),
    [BUNDLE_REGISTRIES_ROUTE]: bundleRegistriesHandler(ctx),
    [PACKAGE_REGISTRY_PROBE_ROUTE]: packageRegistryProbeHandler(seamOf(ctx)),
    [BUNDLE_INSPECT_ROUTE]: bundleInspectHandler(ctx),
    [MARKET_GIT_PROBE_ROUTE]: gitProbeHandler(input.runGit === undefined ? {} : { runGit: input.runGit }),
    ...(diag === undefined
      ? {}
      : { [DIAG_RECORDS_ROUTE]: diagRecordsHandler({ ...diag, dirOf: () => profile.dirOf(ctx) }) }),
    [MODULE_VERSIONS_ROUTE]: moduleVersionsHandler(
      ctx,
      seamOf(ctx),
      running,
      () => profile.selfUpdateView(basename(profile.dirOf(ctx) ?? '')),
      prereleaseChannels,
      diag?.recorder,
      input.journal?.(),
    ),
  };
}
