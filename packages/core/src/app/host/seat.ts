import { runtimeCapabilitiesOf, type AdapterSet } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { NeedProbeInput } from '@dsh-workbench/shared/host-internal/unit';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { PANEL_STATE_SERVICE, PANELS_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { UNITS_SERVICE, needsOf } from '@dsh-workbench/shared/host-internal/unit';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import type { PostWrite } from '@dsh-workbench/shared/host-internal/runtime';
import type { ContextRenderer } from '@/shared/api/host/prompt/context-inject';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { FactLog, UnitCall } from '@dsh-workbench/shared/host-internal/unit';
import { createUnitRegistry, installableUnitsOf } from '@/kernel/host/unit-registry';
import { createUnitProbe, probeRosterOf } from '@/kernel/host/unit-probe';
import { createUnitLifecycle } from '@/kernel/host/unit-lifecycle';
import { UNIT_HEALTH_SERVICE, createUnitHealth } from '@/kernel/host/unit-health';
import { createLongTaskRegistryPort } from '@dsh-workbench/shared/host-internal/unit';
import { providePort, portOf } from '@/kernel/host/host-ports';
import { mountUnits } from '@/kernel/host/mount-units';
import { assembleHostUnits } from '@/app/units/host';
import { mountBuildPush } from '@/shared/api/host/unit/build-push';
import { mountPluginTools } from '@/app/units/host-plugin-tools';
import { createWorkspaceStore } from '@dsh-workbench/shared/host-internal/runtime';
import { createDraftStore } from '@dsh-workbench/shared/host-internal/plugin';
import { shellLongTaskRows } from '@/shared/api/host/unit/long-tasks';
import { notifyLongTaskTreeChange } from '@/shared/api/host/unit/long-task-notice';
import { createPostChannels } from '@/shared/api/host/host/post-channels';
import { bootOkAction } from '@/shared/api/host/host/boot-ok';
import { diagClientAction } from '@/shared/api/host/diag/diag-client-act';
import { workbenchSettingsAction } from '@/shared/api/host/workbench/workbench-settings';
import { sidebarEditionAction } from '@/shared/api/host/workbench/sidebar-edition';
import type { HostRoutes } from './routes';
import type { HostGateReader, HostToolScope } from './tool-scope';
import { LONG_TASKS_ROUTE } from '@dsh-workbench/shared/contract/protocol/long-tasks';
import { UNIT_MANIFESTS_ROUTE } from '@dsh-workbench/shared/contract/protocol/unit-manifests';
import { ensurePreflightRoute } from '@/shared/api/host/workbench/preflight-fallback';
import { browserExtensionInputOf } from '@/shared/api/host/workbench/shipped-adapter-set';
import { diagHostOf } from '@/shared/api/host/diag/diag-routes';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
import { effectiveWorkspaceOf } from '@/shared/api/host/workbench/workspace-root';
import type { AgentsLookup } from '@/shared/api/host/unit/notice';
import { createHostActions, createPanelStateStore, toolUnits, createValueHandoff } from '@dsh-workbench/shared/host-internal/unit';
import { createFlowAgentGateway } from '@/shared/api/host/flow/agent';
import { workbenchStateHost } from '@/modules/panels';
import { warn } from '@/shared/api/host/host/host-log';
import { asArgs } from '@/shared/api/host/host/host-args';
import { capabilityHandler, runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import { CAPABILITY_ROUTE } from '@dsh-workbench/shared/contract/protocol/host-routes';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export interface HostSeatInput {
  readonly ctx: DshHostContext;
  readonly routes: HostRoutes['routes'];
  readonly seam: Parameters<typeof createUnitProbe>[0]['seam'];
  readonly adapters: AdapterSet;
  readonly probePort: AdapterSet['probe'];
  readonly profileDir: string | null;
  readonly panelState: ReturnType<typeof createPanelStateStore>;
  readonly values: ReturnType<typeof createValueHandoff>;
  readonly facts: FactLog;
  readonly surface: ReturnType<typeof hostSurface>;
  readonly libRunners: Parameters<typeof mountUnits>[1]['libs'];
  readonly runtimeCommands: ReturnType<AdapterSet['runtime']['commands']>;
  readonly flowAgents: ReturnType<typeof createFlowAgentGateway>;
  readonly workbenchState: ReturnType<typeof workbenchStateHost.mount>;
  readonly toolScope: HostToolScope['toolScope'];
  readonly settings: HostToolScope['settings'];
  readonly hostRoutes: HostRoutes;
  readonly hostActions: ReturnType<typeof createHostActions>;
  readonly runtimeCheck: AdapterSet['runtime']['check'];
  readonly runtimeProfile: ReturnType<NonNullable<AdapterSet['runtime']['profile']>> | null;
  readonly capabilities: ReturnType<typeof runtimeCapabilitiesOf>;
  readonly renderers?: Map<string, ContextRenderer>;
  readonly bindGates?: (reader: HostGateReader) => void;
}

export function assembleHostSeat(input: HostSeatInput) {
  const {
    ctx,
    routes,
    seam,
    adapters,
    probePort,
    profileDir,
    panelState,
    values,
    facts,
    surface,
    libRunners,
    runtimeCommands,
    flowAgents,
    workbenchState,
    toolScope,
    settings,
    hostRoutes,
    hostActions,
  } = input;
  const units = createUnitRegistry({
    declarationOf: adapters.plugins?.declarationLookup(profileDir) ?? (() => undefined),
    workbenchVersion: runningVersionOf(import.meta.url),
    logger: ctx.logger,
  });
  providePort(ctx, UNITS_SERVICE, units);
  providePort(ctx, PANEL_STATE_SERVICE, panelState);
  assembleHostUnits(units);
  mountBuildPush({ ctx, units, apply: hostRoutes.profileApply.apply, profileDir });
  const liveManifests = (): readonly UnitManifest[] => units.manifests();
  const probeRoster = (): readonly UnitManifest[] =>
    probeRosterOf(liveManifests(), new Set(installableUnitsOf(units)));
  const probeInput = (manifest: UnitManifest): NeedProbeInput => ({ unit: manifest.id, needs: needsOf(manifest) });
  const releasedOf = (unit: string): boolean => portOf(ctx, PANELS_SERVICE)?.isReleased(unit) ?? false;
  const probeOne = createUnitProbe({
    ...(seam === undefined ? {} : { seam }),
    runtimeCommands,
    inputs: () => probeRoster().map(probeInput),
    released: releasedOf,
    ...(probePort === undefined ? {} : { probe: (options) => probePort.probeUnits(options) }),
  });
  const store = createWorkspaceStore({ logger: ctx.logger, diag: hostRuntimeOf(ctx).diagRoutesOf(diagHostOf(ctx)).recorder });
  const drafts = createDraftStore();
  ctx.effect(
    () => () => drafts.dispose(),
    `${PLUGIN_ID}: 卸载时把会话草稿目录清掉`,
  );
  const unitsOfTool = (): ReturnType<typeof toolUnits> => toolUnits(liveManifests());
  const pluginTools = mountPluginTools({
    ctx, seam, adapters, units, routes, profileDir, unitsOfTool,
  });
  const postChannels = createPostChannels({
    ctx,
    facts,
    shellActions: [
      hostActions.configSyncAction(hostRoutes.configSync),
      hostActions.profileCreateAction(hostRoutes.profileCreate),
      sidebarEditionAction(hostRoutes.sidebarEdition),
      bootOkAction({ version: () => runningVersionOf(import.meta.url) ?? '' }),
      workbenchSettingsAction(settings),
      diagClientAction(hostRoutes.diagRecorder),
    ],
    diag: hostRoutes.diagRecorder,
  });
  const renderers = input.renderers ?? new Map<string, ContextRenderer>();
  const longTaskRegistries = createLongTaskRegistryPort();
  function wrote(resource: string, write: PostWrite): void {
    const unit = lifecycle.ownerOf(resource);
    if (unit !== undefined) {
      facts.bump(callFacts(unit, { source: resource, args: asArgs(write.args), result: write.result }));
    }
  }
  const lifecycle = createUnitLifecycle({
    mount: (host, longTaskRuns) =>
      mountUnits([host], {
        ctx,
        logger: ctx.logger,
        manifests: liveManifests,
        ownedUnits: () => units.owned(),
        installable: () => installableUnitsOf(units),
        store,
        drafts,
        data: adapters.data,
        libs: libRunners,
        probe: (unit, options) => probeOne(unit, options?.force ?? false, options?.needs),
        values, surface,
        workspaceRootOf: (exec) => effectiveWorkspaceOf(ctx, exec),
        bumpFacts: (names) => facts.bump(names),
        ...(seam === undefined ? {} : { seam }),
        longTasks: {
          registries: longTaskRegistries,
          bump: (names) => facts.bump([...names, LONG_TASKS_ROUTE]),
          notifyTree: (change) =>
            notifyLongTaskTreeChange(ctx.get('agents') as AgentsLookup | undefined, host.unit, change, {
              noticers: workbenchState.noticers,
              held: workbenchState.held,
            }),
        },
        longTaskRuns, agents: flowAgents.port, ai: flowAgents.ai,
      }),
    routes,
    renderers,
    onGateChange: () => toolScope.reapply(),
    warn: (message) => ctx.logger?.warn?.(message),
    postChannels,
    wrote,
  });
  input.bindGates?.(() => lifecycle.gates());
  const health = createUnitHealth({
    failureOf: (unit) => lifecycle.failureOf(unit)?.reason,
    units,
  });
  providePort(ctx, UNIT_HEALTH_SERVICE, health);
  routes[UNIT_MANIFESTS_ROUTE] = () => ({
    ok: true,
    manifests: units.manifests(),
    installable: installableUnitsOf(units),
    refusals: health.refusals(),
  });
  routes[LONG_TASKS_ROUTE] = () => ({ ok: true, runs: shellLongTaskRows(lifecycle.longTaskRuns()) });
  const factsOfUnit = (unit: string): readonly string[] => lifecycle.factsOfUnit(unit);
  const callFacts = (unit: string, call: UnitCall): readonly string[] => lifecycle.factsOf(unit, call);
  const declaredNoteTools = (): ReadonlySet<string> => lifecycle.declaredNotes();
  const runtimeCheck = input.runtimeCheck;
  const runtimeProfile = input.runtimeProfile;
  const sync = (): void => {
    lifecycle.sync(units.all());
  };
  if (seam === undefined) {
    hostLogOf(ctx).warn('没有 shell 服务：需要执行缝的模块会降级');
  } else {
    if (probePort !== undefined) {
      try {
        probePort.registerPreflight({
          routes,
          ctx,
          seam,
          runtimeCommands,
          ...browserExtensionInputOf(adapters.runtime, ctx),
          runtimeCapabilities: input.capabilities,
          ...(runtimeCheck === undefined ? {} : { runtimeCheck: () => runtimeCheck(ctx) }),
          ...(runtimeProfile === null ? {} : { runtimeLabel: runtimeProfile.label }),
          warmReads: () => lifecycle.warmReads(),
          diag: hostRuntimeOf(ctx).diagRoutesOf(diagHostOf(ctx)).recorder,
        });
      } catch (error) {
        warn(ctx, `适配器注册预检失败：${messageOf(error)}`);
      }
    }
    routes[CAPABILITY_ROUTE] = capabilityHandler(async (unit, force) => {
      if (unit === undefined) {
        if (probePort === undefined) return { units: [] };
        const common = { seam, runtimeCommands, force };
        const found = await probePort.probeUnits({ ...common, units: probeRoster().map(probeInput) });
        return { units: found.map((item) => ({ ...item, released: releasedOf(item.unit) })) };
      }
      const failure = health.failureOf(unit);
      if (failure !== undefined) {
        return { unit, status: 'failed', required: [], missing: [], detail: failure };
      }
      return probeOne(unit, force);
    });
  }
  ensurePreflightRoute(routes, {
    ...(runtimeCheck === undefined ? {} : { check: () => runtimeCheck(ctx) }),
    ...(runtimeProfile === null ? {} : { label: runtimeProfile.label }),
    log: (message) => warn(ctx, `预检：${message}`),
  });

  sync();

  ctx.effect(() => () => {
    lifecycle.dispose();
    longTaskRegistries.dispose();
  }, `${PLUGIN_ID}: 卸载时把单元摘干净`);
  ctx.effect(() => units.subscribe(sync), `${PLUGIN_ID}: 注册表变了就增删（装/卸一个模块 = 挂/卸它的面）`);

  return {
    units,
    lifecycle,
    health,
    store,
    drafts,
    panelState,
    pluginTools,
    postChannels,
    renderers,
    sync,
    unitsOfTool,
    factsOfUnit,
    callFacts,
    declaredNoteTools,
  };
}

export type HostSeat = ReturnType<typeof assembleHostSeat>;
