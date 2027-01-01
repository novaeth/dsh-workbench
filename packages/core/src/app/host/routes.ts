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
import { diagHostOf } from '@/shared/api/host/diag/diag-routes';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
import { diagnoseModuleRows } from '@/shared/api/host/module/module-rows-sync';
import { warn } from '@/shared/api/host/host/host-args';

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

export function assembleHostRoutes(input: HostRoutesInput) {
  const {
    ctx,
    facts,
    adapters,
    resolution,
    loaded,
    adapterProblems,
    capabilities,
    runtimeProfile,
    profileDir,
    hostActions,
  } = input;
  const routes: RouteTable = createHostRoutes({
    ctx,
    facts,
    runtimes: input.runtimes,
    running: input.running,
    profile: input.profile,
    journal: () => portOf(ctx, MARKET_JOURNAL_SERVICE)?.reads,
    diag: hostRuntimeOf(ctx).diagRoutesOf(diagHostOf(ctx)),
    runGit: input.runGit,
  });
  routes[WORKSPACE_FOLDERS_ROUTE] = () => workspaceFolderPathsOf(ctx);
  mountRecentSeats({ ctx, routes, bump: (names) => facts.bump(names) });
  const diagRecorder = hostRuntimeOf(ctx).diagRoutesOf(diagHostOf(ctx)).recorder;
  const baseHealth = routes.health;
  const adapterFailure = loaded.ok || loaded.failure === 'not-configured' ? null : loaded.failure;
  const adapterSpec = loaded.spec ?? null;
  bootChores({ ctx, supply: adapters.supply.modules, home: dshHome(), profileDir, log: (message) => warn(ctx, message) });
  const surface = hostSurface({ profile: profileDir ?? undefined });
  routes.health = async (search) => ({
    ...((await baseHealth?.(search)) as Record<string, unknown>),
    capabilities,
    moduleRows: diagnoseModuleRows(profileDir),
    runtimeProfile,
    surface,
    adapterSet: {
      configured: adapterSpec,
      active: adapters.id,
      id: adapters.id,
      version: adapters.version,
      usesDefaults: resolution.usedDefaults,
      defaulted: resolution.defaulted,
      problems: adapterProblems,
      failure: adapterFailure,
      detail: adapterFailure === null ? null : !loaded.ok ? loaded.detail : null,
      messageKey: adapterFailure === null ? null : `adapterSet.${adapterFailure}`,
      messageParams: { spec: adapterSpec ?? '' },
    },
  });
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
  return {
    routes,
    diagRecorder,
    surface,
    profileApply,
    sidebarEdition,
    configSync,
    profileCreate,
  };
}

export type HostRoutes = ReturnType<typeof assembleHostRoutes>;
