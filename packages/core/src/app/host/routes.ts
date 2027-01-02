import { basename } from 'node:path';
import type { AdapterSet, AdapterSetResolution } from '@dsh-workbench/shared/host-internal/adapters';
import { runtimeCapabilitiesOf } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { MARKET_JOURNAL_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { dshHome } from '@dsh-workbench/shared/host-internal/data';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { FactLog } from '@dsh-workbench/shared/host-internal/unit';
import { CONFIG_SYNC_ROUTE } from '@dsh-workbench/shared/contract/protocol/config-sync';
import { PROFILE_CREATE_ROUTE } from '@dsh-workbench/shared/contract/protocol/profile-create';
import { profileSetupRunnerOf } from '@dsh-workbench/shared/host-internal/profile';
import { WORKBENCH_SEAM } from '@dsh-workbench/shared/host-internal/seam';
import { SIDEBAR_EDITION_ROUTE } from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import { WORKSPACE_FOLDERS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workspace-folders';
import { portOf } from '@/kernel/host/host-ports';
import { mountRecentSeats } from '@/modules/sessions/model/recent-seat-host';
import { createHostRoutes } from '@/shared/api/host/host/host-routes';
import { bootChores } from '@/shared/api/host/host/boot-chores';
import { createProfileApply } from '@/shared/api/host/workbench/profile-apply';
import { mountSidebarEdition, sidebarEditionHandler } from '@/shared/api/host/workbench/sidebar-edition';
import { workspaceFolderPathsOf } from '@/shared/api/host/workbench/workspace-root';
import { mountWorkbenchModuleRows } from '@/shared/api/host/workbench/workbench-module-rows';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
import { diagnoseModuleRows } from '@/shared/api/host/module/module-rows-sync';
import { warn } from '@/shared/api/host/host/host-log';

type HostActions = ReturnType<typeof import('@dsh-workbench/shared/host-internal/unit').createHostActions>;
type ProfilePort = NonNullable<AdapterSet['profile']>;

export interface HostRoutesInput {
  readonly ctx: DshHostContext;
  readonly facts: FactLog;
  readonly runtimes: Parameters<typeof createHostRoutes>[0]['runtimes'];
  readonly running: string | undefined;
  readonly profile: ProfilePort;
  readonly runGit: Parameters<typeof createHostRoutes>[0]['runGit'];
  readonly adapters: AdapterSet;
  readonly resolution: AdapterSetResolution;
  readonly loaded: AdapterSetResolution['load'];
  readonly adapterProblems: readonly string[];
  readonly capabilities: ReturnType<typeof runtimeCapabilitiesOf>;
  readonly runtimeProfile: ReturnType<NonNullable<AdapterSet['runtime']['profile']>> | null;
  readonly profileDir: string | null;
  readonly packageRoot: string;
  readonly hostActions: HostActions;
}

function patchedHealthRouteOf(
  baseHealth: RouteTable['health'],
  patch: Record<string, unknown>,
): NonNullable<RouteTable['health']> {
  return async (search) => ({
    ...((await baseHealth?.(search)) as Record<string, unknown>),
    ...patch,
  });
}

function baseRoutesOf(
  input: HostRoutesInput,
  ctx: DshHostContext,
  facts: FactLog,
  diagRoutes: ReturnType<ReturnType<typeof hostRuntimeOf>['diagRoutes']>,
): RouteTable {
  const routes: RouteTable = createHostRoutes({
    ctx,
    facts,
    runtimes: input.runtimes,
    running: input.running,
    profile: input.profile,
    journal: () => portOf(ctx, MARKET_JOURNAL_SERVICE)?.reads,
    diag: diagRoutes,
    runGit: input.runGit,
  });
  routes[WORKSPACE_FOLDERS_ROUTE] = () => workspaceFolderPathsOf(ctx);
  mountRecentSeats({ ctx, routes, bump: (names) => facts.bump(names) });
  return routes;
}

function adapterSetHealthOf(input: HostRoutesInput): Record<string, unknown> {
  const { adapters, resolution, loaded, adapterProblems } = input;
  const failure = loaded.ok || loaded.failure === 'not-configured' ? null : loaded.failure;
  const spec = loaded.spec ?? null;
  return {
    configured: spec,
    active: adapters.id,
    id: adapters.id,
    version: adapters.version,
    usesDefaults: resolution.usedDefaults,
    defaulted: resolution.defaulted,
    problems: adapterProblems,
    failure,
    detail: failure === null ? null : !loaded.ok ? loaded.detail : null,
    messageKey: failure === null ? null : `adapterSet.${failure}`,
    messageParams: { spec: spec ?? '' },
  };
}

function profileRoutesOf(input: HostRoutesInput, ctx: DshHostContext, routes: RouteTable) {
  const { profileDir, hostActions } = input;
  const profileApply = createProfileApply(ctx);
  const sidebarEdition = mountSidebarEdition(ctx, {
    profileDir,
    reconcile: profileApply.reconcile,
    warn: (message: string) => warn(ctx, message),
  });
  mountWorkbenchModuleRows(ctx, { profileDir, warn: (message: string) => warn(ctx, message) });
  const self = profileDir === null ? '' : basename(profileDir);
  const configSync = { home: dshHome(), self, profileDir, reconcile: profileApply.reconcile };
  const profileCreate = {
    home: dshHome(),
    self,
    packageRoot: input.packageRoot,
    runSetup: profileSetupRunnerOf(portOf(ctx, WORKBENCH_SEAM, false), input.packageRoot),
  };
  routes[CONFIG_SYNC_ROUTE] = hostActions.configSyncHandler(configSync);
  routes[PROFILE_CREATE_ROUTE] = hostActions.profileCreateHandler(profileCreate);
  routes[SIDEBAR_EDITION_ROUTE] = sidebarEditionHandler(sidebarEdition);
  return { profileApply, sidebarEdition, configSync, profileCreate };
}

function finishRoutesOf(input: HostRoutesInput, routes: RouteTable, diagRecorder: ReturnType<ReturnType<typeof hostRuntimeOf>['diagRecorder']>) {
  const ctx = input.ctx;
  const adapters = input.adapters;
  bootChores({ ctx, supply: adapters.supply.modules, home: dshHome(), profileDir: input.profileDir, log: (message) => warn(ctx, message) });
  const surface = hostSurface({ profile: input.profileDir ?? undefined });
  routes.health = patchedHealthRouteOf(routes.health, {
    capabilities: input.capabilities,
    moduleRows: diagnoseModuleRows(input.profileDir),
    runtimeProfile: input.runtimeProfile,
    surface,
    adapterSet: adapterSetHealthOf(input),
  });
  return { routes, diagRecorder, surface, ...profileRoutesOf(input, input.ctx, routes) };
}

export function assembleHostRoutes(input: HostRoutesInput) {
  const diagRoutes = hostRuntimeOf(input.ctx).diagRoutes();
  const routes = baseRoutesOf(input, input.ctx, input.facts, diagRoutes);
  return finishRoutesOf(input, routes, diagRoutes.recorder);
}

export type HostRoutes = ReturnType<typeof assembleHostRoutes>;
