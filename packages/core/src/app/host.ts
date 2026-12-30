import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import type { UnitManifest } from '@dsh-workbench/shared';
import { provideWorkbenchSeam } from '@/shared/api/host/workbench/workbench-seam';
import { holdHostLock } from '@/shared/api/host/host/host-lock';
import { holdHostLeaseEffect, waitOutReinstall } from '@/shared/api/host/host/host-lease';
import { bootChores, seedRuntime } from '@/shared/api/host/host/boot-chores';
import { diagnoseModuleRows } from '@/shared/api/host/module/module-rows-sync';
import { bootOkAction } from '@/shared/api/host/host/boot-ok';
import { diagClientAction } from '@/shared/api/host/diag/diag-client-act';
import { createGitRunner, runGitProcess } from '@/shared/api/host/git/git-process';
import { browserExtensionInputOf, shippedAdapterSet } from '@/shared/api/host/workbench/shipped-adapter-set';
import { ensurePreflightRoute } from '@/shared/api/host/workbench/preflight-fallback';
import { createHostRoutes } from '@/shared/api/host/host/host-routes';
import { diagHostOf, diagRoutesOf } from '@/shared/api/host/diag/diag-routes';
import { assembleHostUnits } from '@/app/units/host';
import { createPostChannels } from '@/shared/api/host/host/post-channels';
import { takeHeldNotices, type AgentsLookup } from '@/shared/api/host/diy/diy-debug-act';
import { registerDiyActs } from '@/shared/api/host/diy/diy-acts';
import type { PostWrite } from '@dsh-workbench/shared/host-internal/runtime';
import { adapterContractProblems, runtimeCapabilitiesOf } from '@dsh-workbench/shared/host-internal/adapters';
import { dshHome, workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import {
  capabilityHandler,
  registerApi,
  registerPanelState,
  runningVersionOf,
} from '@dsh-workbench/shared/host-internal/runtime';
import { PANEL_STATE_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { createFactLog, createHostActions, createPanelStateStore, toolUnits } from '@dsh-workbench/shared/host-internal/unit';
import { profileDirOf } from '@dsh-workbench/shared/host-internal/supply';

import { createMcpScope, registeredToolNames } from '@/shared/api/host/prompt/pack-scope';
import { mountWorkbenchSettings, workbenchSettingsAction } from '@/shared/api/host/workbench/workbench-settings';
import { mountModuleModels } from '@/shared/api/host/module/module-model';
import { basename } from 'node:path';
import { registerFactStream } from '@/shared/api/host/host/events';
import { registerWorkshopSession } from '@/shared/api/host/workbench/workshop-session';
import {
  WORKBENCH_ADAPTERS,
  resolveAdapterSet,
  type AdapterSet,
  type WorkbenchConfig,
} from '@dsh-workbench/shared/host-internal/adapters';
import { needsOf, type NeedProbeInput } from '@dsh-workbench/shared/host-internal/base';
import { UNIT_MANIFESTS_ROUTE } from '@dsh-workbench/shared/contract/protocol/unit-manifests';
import { LONG_TASKS_ROUTE } from '@dsh-workbench/shared/contract/protocol/long-tasks';
import { WORKSPACE_FOLDERS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workspace-folders';
import { shellLongTaskRows } from '@/shared/api/host/unit/long-tasks';
import { createContextInjector, installContextInject, type ContextRenderer } from '@/shared/api/host/prompt/context-inject';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { UnitCall, ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { mountUnits } from '@/kernel/host/mount-units';
import { createLongTaskRegistries } from '@/kernel/host/long-task-registries';
import { createUnitLifecycle } from '@/kernel/host/unit-lifecycle';
import { UNIT_HEALTH_SERVICE, createUnitHealth } from '@/kernel/host/unit-health';
import { createUnitProbe, probeRosterOf } from '@/kernel/host/unit-probe';
import { createUnitRegistry, installableUnitsOf } from '@/kernel/host/unit-registry';
import { createProfileApply } from '@/shared/api/host/workbench/profile-apply';
import { mountBuildPush } from '@/shared/api/host/unit/build-push';
import { bindRosterFacts } from '@/shared/api/host/unit/unit-roster-facts';
import { createDraftStore } from '@dsh-workbench/shared/host-internal/drafts';
import { createWorkspaceStore } from '@dsh-workbench/shared/host-internal/runtime';
import { withLibRunners } from '@dsh-workbench/shared/host-internal/supply';
import { CONFIG_SYNC_ROUTE } from '@dsh-workbench/shared/contract/protocol/config-sync';
import { PROFILE_CREATE_ROUTE } from '@dsh-workbench/shared/contract/protocol/profile-create';
import { SIDEBAR_EDITION_ROUTE } from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import { mountSidebarEdition, sidebarEditionAction, sidebarEditionHandler } from '@/shared/api/host/workbench/sidebar-edition';
import { mountRecentSeats } from '@/modules/sessions/model/recent-seat-host';
import { mountWorkbenchModuleRows } from '@/shared/api/host/workbench/workbench-module-rows';
import { createPresetScope } from '@/shared/api/host/prompt/preset-scope';
import { createClosedReasonOf } from '@/shared/api/host/tool/closed-tool-gate';
import { effectiveWorkspaceOf, workspaceFolderPathsOf } from '@/shared/api/host/workbench/workspace-root';
import { registerWorkbenchPriority } from '@/shared/api/host/workbench/workbench-priority';
import { registerWorkbenchEnvironment } from '@/shared/api/host/workbench/workbench-environment';
import { createValueHandoff } from '@dsh-workbench/shared/host-internal/unit';
import {
  MARKET_JOURNAL_SERVICE,
  PANELS_SERVICE,
  PLUGIN_ID,
  UNITS_SERVICE,
} from '@dsh-workbench/shared/host-internal/base';
import { asArgs, warn } from '../shared/api/host/host/host-args';
import { createApprovalGate } from '@/shared/api/host/tool/approval-gate';
import { registerBootThemeGuard } from '@/shared/api/host/host/boot-theme-guard';
import { mountDiyPreset } from '@/shared/api/host/diy-preset/diy-preset-host';
import { createFlowAgentGateway, FLOW_CHILD_HIDDEN_TOOLS, flowChildHiddenNames } from '@/shared/api/host/flow/agent';
import { notifyLongTaskTreeChange } from '@/shared/api/host/unit/long-task-notice';
import { installToolResultEffects, provideToolNames } from '@/shared/api/host/tool/tool-result-effects';
import { diyFlowPromptHost, workbenchStateHost } from '@/modules/panels';
import { portOf, providePort } from '@/kernel/host/host-ports';
import { mountPluginTools } from './units/host-plugin-tools';
export const name = 'dsh-workbench';
export const inject = ['webServer'];
export async function apply(ctx: DshHostContext, config?: WorkbenchConfig): Promise<void> {
  const reinstallDeadline = await waitOutReinstall((message) => warn(ctx, message));
  const seam = provideWorkbenchSeam(ctx);
  const workbenchState = workbenchStateHost.mount(ctx, { ...(ctx.logger === undefined ? {} : { logger: ctx.logger }) });
  const runGit = seam === undefined ? runGitProcess : createGitRunner(seam);
  registerBootThemeGuard(ctx);
  const flowAgents = createFlowAgentGateway(ctx);
  const facts = createFactLog();
  const toolNames = provideToolNames(ctx);
  const values = createValueHandoff();
  const panelState = createPanelStateStore();
  const resolved = await resolveAdapterSet(ctx, config?.adapterSet, () => shippedAdapterSet(ctx));
  const adapters: AdapterSet = resolved.set;
  const loaded = resolved.load;
  const hostActions = createHostActions();
  const profile = adapters.profile ?? { dirOf: profileDirOf, selfUpdateView: () => undefined };
  const probePort = adapters.probe;
  const profileDir = profile.dirOf(ctx);
  await waitOutReinstall((message) => warn(ctx, message), reinstallDeadline);
  holdHostLeaseEffect(ctx, { profileDir, profile: profileDir === null ? '' : basename(profileDir),
    version: runningVersionOf(import.meta.url), onProblem: (message) => warn(ctx, message) });
  seedRuntime(ctx, adapters, import.meta.url);
  if (loaded.ok) {
    ctx.logger?.info?.(`[dsh-workbench] 适配器集合：${adapters.id}@${adapters.version}（${loaded.spec}）`);
  } else if (loaded.failure !== 'not-configured') {
    ctx.logger?.warn?.(`[dsh-workbench] 适配器集合没生效（${loaded.failure}）：${loaded.detail}；先用默认集合`);
  }
  providePort(ctx, WORKBENCH_ADAPTERS, adapters);
  const adapterProblems = adapterContractProblems(adapters, ctx);
  for (const problem of adapterProblems) warn(ctx, `[dsh-workbench] 适配器契约：${problem}`);
  ctx.effect(() => () => adapters.data.dispose?.(), `${PLUGIN_ID}: 卸载时停掉数据侧的空闲回收`);
  const runtimeCommands = adapters.runtime.commands(ctx);
  const runtimeHealth = adapters.runtime.health(ctx);
  const libRunners =
    adapters.libs === undefined
      ? undefined
      : withLibRunners(adapters.libs, adapters.runtime.runners(ctx, adapters.data), ctx.logger);
  const routes = createHostRoutes({
    ctx,
    facts,
    runtimes: runtimeHealth,
    running: runningVersionOf(import.meta.url),
    profile,
    journal: () => portOf(ctx, MARKET_JOURNAL_SERVICE)?.reads,
    diag: diagRoutesOf(workbenchRoot(), diagHostOf(ctx)),
    runGit,
  });
  routes[WORKSPACE_FOLDERS_ROUTE] = () => workspaceFolderPathsOf(ctx);
  mountRecentSeats({ ctx, routes, bump: (names) => facts.bump(names) });
  const diagRecorder = diagRoutesOf(workbenchRoot(), diagHostOf(ctx)).recorder;
  const baseHealth = routes.health;
  const adapterFailure = loaded.ok || loaded.failure === 'not-configured' ? null : loaded.failure;
  const adapterSpec = loaded.spec ?? null;
  const capabilities = runtimeCapabilitiesOf(adapters, ctx);
  const runtimeProfile = adapters.runtime.profile?.(ctx) ?? null;
  const runtimeCheck = adapters.runtime.check;
  bootChores({ ctx, supply: adapters.supply.modules, home: dshHome(), profileDir, log: (message) => warn(ctx, message) });
  const surface = hostSurface({ profile: profileDir ?? undefined });
  routes.health = async (search) => ({
    ...((await baseHealth?.(search)) as Record<string, unknown>),
    capabilities,
    moduleRows: diagnoseModuleRows(profileDir),
    runtimeProfile, surface,
    adapterSet: {
      configured: adapterSpec,
      active: adapters.id,
      id: adapters.id,
      version: adapters.version,
      usesDefaults: resolved.usedDefaults,
      defaulted: resolved.defaulted,
      problems: adapterProblems,
      failure: adapterFailure,
      detail: adapterFailure === null ? null : !loaded.ok ? loaded.detail : null,
      messageKey: adapterFailure === null ? null : `adapterSet.${adapterFailure}`,
      messageParams: { spec: adapterSpec ?? '' },
    },
  });
  const renderers = new Map<string, ContextRenderer>();
  const packageRoot = adapters.runtime.packageRoot(import.meta.url);
  const profileApply = createProfileApply(ctx);
  const applyProfile = profileApply.apply;
  const reconcileProfile = profileApply.reconcile;
  const sidebarEdition = mountSidebarEdition(ctx, {
    profileDir,
    reconcile: reconcileProfile,
    warn: (message: string) => warn(ctx, message),
  });
  mountWorkbenchModuleRows(ctx, { profileDir, warn: (message: string) => warn(ctx, message) });
  const configSync = {
    home: dshHome(),
    self: profileDir === null ? '' : basename(profileDir),
    profileDir,
    reconcile: reconcileProfile,
  };
  const profileCreate = { home: dshHome(), self: profileDir === null ? '' : basename(profileDir), packageRoot };
  routes[CONFIG_SYNC_ROUTE] = hostActions.configSyncHandler(configSync);
  routes[PROFILE_CREATE_ROUTE] = hostActions.profileCreateHandler(profileCreate);
  routes[SIDEBAR_EDITION_ROUTE] = sidebarEditionHandler(sidebarEdition);
  const units = createUnitRegistry({
    declarationOf: adapters.plugins?.declarationLookup(profileDir) ?? (() => undefined),
    workbenchVersion: runningVersionOf(import.meta.url),
    logger: ctx.logger,
  });
  providePort(ctx, UNITS_SERVICE, units);
  providePort(ctx, PANEL_STATE_SERVICE, panelState);
  assembleHostUnits(units);
  mountBuildPush({ ctx, units, apply: applyProfile, profileDir });
  const liveManifests = (): readonly UnitManifest[] => units.manifests();
  const probeRoster = (): readonly UnitManifest[] =>
    probeRosterOf(liveManifests(), new Set(installableUnitsOf(units)));
  const probeInput = (manifest: UnitManifest): NeedProbeInput => ({ unit: manifest.id,
    needs: needsOf(manifest),
  });
  const releasedOf = (unit: string): boolean => portOf(ctx, PANELS_SERVICE)?.isReleased(unit) ?? false;
  const probeOne = createUnitProbe({
    ...(seam === undefined ? {} : { seam }),
    runtimeCommands,
    inputs: () => probeRoster().map(probeInput),
    released: releasedOf,
    ...(probePort === undefined ? {} : { probe: (options) => probePort.probeUnits(options) }),
  });
  const store = createWorkspaceStore({ logger: ctx.logger, diag: diagRoutesOf(workbenchRoot(), diagHostOf(ctx)).recorder });
  const drafts = createDraftStore();
  ctx.effect(
    () => () => drafts.dispose(),
    `${PLUGIN_ID}: 卸载时把会话草稿目录清掉`,
  );
  const unitsOfTool = (): ReturnType<typeof toolUnits> => toolUnits(liveManifests());
  const settings = mountWorkbenchSettings({ ctx, routes, root: workbenchRoot() });
  mountModuleModels({ ctx, routes });
  mountDiyPreset({ ctx, routes, settings });
  registerWorkshopSession(ctx);
  const mcpScope = createMcpScope({ ctx, reapply: () => toolScope.reapply(), settings });
  const toolScope = createPresetScope({
    ctx,
    deniedTools: (context) => deniedNow(context),
    logger: ctx.logger,
  });
  ctx.effect(
    () => units.subscribe(() => toolScope.reapply()),
    `${PLUGIN_ID}: 单元清单变了就把工具面重新收一遍`,
  );
  const pluginTools = mountPluginTools({
    ctx, seam, adapters, units, routes, profileDir, unitsOfTool,
  });
  const postChannels = createPostChannels({
    ctx,
    facts,
    shellActions: [
      hostActions.configSyncAction(configSync),
      hostActions.profileCreateAction(profileCreate),
      sidebarEditionAction(sidebarEdition),
      bootOkAction({ version: () => runningVersionOf(import.meta.url) ?? '' }),
      workbenchSettingsAction(settings),
      diagClientAction(diagRecorder),
    ],
    diag: diagRecorder,
  });
  function wrote(resource: string, write: PostWrite): void {
    const unit = lifecycle.ownerOf(resource);
    if (unit !== undefined) {
      facts.bump(callFacts(unit, { source: resource, args: asArgs(write.args), result: write.result }));
    }
  }
  const longTaskRegistries = createLongTaskRegistries();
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
        git: adapters.git,
        commands: adapters.commands,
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
  const deniedNow = (context: ToolScopeContext): readonly string[] => {
    const gates = lifecycle.gates().flatMap((gate) => gate.deniedTools(context));
    if (context.session === null || !flowAgents.isChild(context.session)) {
      return [...new Set([...gates, ...mcpScope.denied(context)])];
    }
    const hidden = [...FLOW_CHILD_HIDDEN_TOOLS, ...flowChildHiddenNames(registeredToolNames(ctx))];
    return [...new Set([...gates, ...mcpScope.denied(context), ...hidden])];
  };
  const closedReasonOf = createClosedReasonOf({
    ctx,
    gates: () => lifecycle.gates(),
  });
  const declaredNoteTools = (): ReadonlySet<string> =>
    lifecycle.declaredNotes();
  const sync = (): void => {
    lifecycle.sync(units.all());
  };
  if (seam === undefined) {
    ctx.logger?.warn?.('[dsh-workbench] 没有 shell 服务：需要执行缝的模块会降级');
  } else {
    if (probePort !== undefined) {
      try {
        probePort.registerPreflight({
          routes,
          ctx,
          seam,
          runtimeCommands,
          ...browserExtensionInputOf(adapters.runtime, ctx),
          runtimeCapabilities: capabilities,
          ...(runtimeCheck === undefined ? {} : { runtimeCheck: () => runtimeCheck(ctx) }),
          ...(runtimeProfile === null ? {} : { runtimeLabel: runtimeProfile.label }),
          warmReads: () => lifecycle.warmReads(),
          diag: diagRoutesOf(workbenchRoot(), diagHostOf(ctx)).recorder,
        });
      } catch (error) {
        warn(ctx, `适配器注册预检失败：${messageOf(error)}`);
      }
    }
    routes.capability = capabilityHandler(async (unit, force) => {
      if (unit === undefined) {
        if (probePort === undefined) return { units: [] };
        const common = {
          seam,
          runtimeCommands,
          force,
        };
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
    log: (message) => warn(ctx, `[dsh-workbench] 预检：${message}`),
  });

  sync();

  ctx.effect(() => () => {
    lifecycle.dispose();
    longTaskRegistries.dispose();
  }, `${PLUGIN_ID}: 卸载时把单元摘干净`);
  ctx.effect(() => units.subscribe(sync), `${PLUGIN_ID}: 注册表变了就增删（装/卸一个模块 = 挂/卸它的面）`);
  ctx.effect(() => holdHostLock((message) => warn(ctx, message)), `${PLUGIN_ID}: 宿主运行时保留一把锁，自更新等它退出后才替换安装包`);
  ctx.effect(() => bindRosterFacts({ units, bump: (names) => facts.bump(names) }), `${PLUGIN_ID}: 花名册变了就把清单那条事实记一笔（浏览器据此重读，不用刷新页面）`);

  installToolResultEffects(ctx, {
    toolNames,
    unitsOfTool,
    declaredFactsOf: (unit, call) => lifecycle.declaredFactsOf(unit, call),
    facts,
    factsOfUnit,
  });

  ctx.effect(() => {
    const off = ctx.on?.('agent/created', (payload) => {
      toolScope.apply(payload?.agent);
      pluginTools?.touch();
      return undefined;
    });
    return () => off?.();
  }, `${PLUGIN_ID}: agent 的工具面按工作区收窄（创建时）`);
  ctx.effect(() => {
    const off = ctx.on?.('system-prompt/assemble', async (_assembly, _context, next) => {
      pluginTools?.touch();
      return next();
    });
    return () => off?.();
  }, `${PLUGIN_ID}: 每次装配前刷新插件命令面（装配期不改工具表：收窄只在注册期）`);
  ctx.effect(() => registerWorkbenchPriority(ctx, flowAgents.isChild), `${PLUGIN_ID}: 工作台工具优先（系统提示词段）`);
  ctx.effect(() => diyFlowPromptHost.register(ctx, flowAgents.isChild), `${PLUGIN_ID}: DIY 流程入口（系统提示词段）`);
  ctx.effect(() => registerWorkbenchEnvironment(ctx, flowAgents.isChild), `${PLUGIN_ID}: 运行环境（系统提示词段）`);
  ctx.effect(() => () => toolScope.disposeAll(), `${PLUGIN_ID}: 卸载时撤销工具面限制`);

  ctx.effect(() => {
    const off = ctx.on?.(
      'tools/pre-execute',
      createApprovalGate({
        ctx,
        toolOf: (name) => unitsOfTool().get(name),
        faceOf: (unit) => lifecycle.mountedOf(unit)?.result,
        declaredNotes: declaredNoteTools,
        deniedReasonOf: closedReasonOf, isFlowChild: flowAgents.isChild,
      }),
    );
    return () => off?.();
  }, `${PLUGIN_ID}: 写操作的用户审批`);

  const injector = createContextInjector({ logger: ctx.logger, renderers });
  ctx.effect(
    () =>
      installContextInject({
        ctx,
        injector,
        apply: (agent) => toolScope.apply(agent),
        held: (agentId) => [...workbenchState.held.take(agentId), ...takeHeldNotices(agentId)],
      }),
    `${PLUGIN_ID}: 对话引用注入`,
  );
  ctx.effect(() => registerFactStream(ctx, facts), `${PLUGIN_ID}: 变更流`);
  ctx.effect(() => registerPanelState(ctx, panelState, diagRecorder), `${PLUGIN_ID}: 面板运行态上报（浏览器半侧报自己的取数与渲染完成）`);
  ctx.effect(
    () => registerDiyActs(ctx, { bump: (names) => facts.bump(names) }, diagRecorder, workbenchState.held),
    `${PLUGIN_ID}: DIY 的两族键（用户按的）`,
  );
  ctx.effect(() => registerApi(ctx, routes, diagRecorder), `${PLUGIN_ID}: HTTP 投影`);
}
