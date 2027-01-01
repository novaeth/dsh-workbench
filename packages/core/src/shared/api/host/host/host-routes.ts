import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { basename } from 'node:path';
import type { ProfilePort } from '@dsh-workbench/shared/host-internal/adapters';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { FactLog } from '@dsh-workbench/shared/host-internal/unit';
import { dshPluginsHandler } from '@dsh-workbench/shared/host-internal/profile';
import { changesHandler, healthHandler } from '@dsh-workbench/shared/host-internal/runtime';
import { seamOf } from '@dsh-workbench/shared/host-internal/seam';
import type { RuntimeStatus } from '@dsh-workbench/shared/host-internal/adapters';
import { DSH_PLUGINS_ROUTE } from '@dsh-workbench/shared/contract/protocol/dsh-plugins';
import { CHANGES_ROUTE, HEALTH_ROUTE } from '@dsh-workbench/shared/contract/protocol/host-routes';
import { prereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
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
import type { MarketReadsFace } from '@/shared/api/host/market/market-journal';
export function createHostRoutes(input: {
  readonly ctx: DshHostContext;
  readonly facts: FactLog;
  readonly runtimes: Readonly<Record<string, RuntimeStatus>>;
  readonly running: string | undefined;
  readonly profile: ProfilePort;
  readonly journal?: (() => MarketReadsFace | undefined) | undefined;
  readonly diag?: DiagRoutesDeps | undefined;
  readonly runGit?: GitRunner | undefined;
}): RouteTable {
  const { ctx, facts, runtimes, running, profile, diag } = input;
  const readPrereleaseChannels = prereleaseChannelsOf(ctx);
  return {
    [HEALTH_ROUTE]: healthHandler(ctx, runtimes),
    [CHANGES_ROUTE]: changesHandler(facts),
    [DSH_PLUGINS_ROUTE]: dshPluginsHandler(ctx),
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
      readPrereleaseChannels,
      running,
      () => profile.selfUpdateView(basename(profile.dirOf(ctx) ?? '')),
      diag?.recorder,
      () => input.journal?.(),
    ),
  };
}
