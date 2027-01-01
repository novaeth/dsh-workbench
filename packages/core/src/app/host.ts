import { basename } from 'node:path';
import { provideWorkbenchSeam } from '@/shared/api/host/workbench/workbench-seam';
import { holdHostLeaseEffect, waitOutReinstall } from '@/shared/api/host/host/host-lease';
import { seedRuntime } from '@/shared/api/host/host/boot-chores';
import { createGitRunner, runGitProcess } from '@/shared/api/host/git/git-process';
import { shippedAdapterSet } from '@/shared/api/host/workbench/shipped-adapter-set';
import { adapterContractProblems, runtimeCapabilitiesOf, resolveAdapterSet, WORKBENCH_ADAPTERS, type AdapterSet, type WorkbenchConfig } from '@dsh-workbench/shared/host-internal/adapters';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { runningVersionOf } from '@dsh-workbench/shared/host-internal/runtime';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { provideToolNames } from '@/shared/api/host/tool/tool-result-effects';
import { withLibRunners, profileDirOf } from '@dsh-workbench/shared/host-internal/supply';
import { createFlowAgentGateway } from '@/shared/api/host/flow/agent';
import { createFactLog, createHostActions, createPanelStateStore, createValueHandoff } from '@dsh-workbench/shared/host-internal/unit';
import { workbenchStateHost } from '@/modules/panels';
import { providePort } from '@/kernel/host/host-ports';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { warn } from '@/shared/api/host/host/host-log';
import { assembleHostRoutes } from './host/routes';
import { assembleHostToolScope, type HostGateReader } from './host/tool-scope';
import { assembleHostSeat, type HostSeat } from './host/seat';
import { assembleHostEffects } from './host/effects';
import { installHostRuntime } from '@/shared/api/host/runtime/host-runtime';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export const name = 'dsh-workbench';
export const inject = ['webServer'];

export async function apply(ctx: DshHostContext, config?: WorkbenchConfig): Promise<void> {
  const reinstallDeadline = await waitOutReinstall((message) => warn(ctx, message));
  installHostRuntime(ctx);
  const seam = provideWorkbenchSeam(ctx);
  const workbenchState = workbenchStateHost.mount(ctx, { ...(ctx.logger === undefined ? {} : { logger: ctx.logger }) });
  const runGit = seam === undefined ? runGitProcess : createGitRunner(seam);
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
  holdHostLeaseEffect(ctx, {
    profileDir,
    profile: profileDir === null ? '' : basename(profileDir),
    version: runningVersionOf(import.meta.url),
    onProblem: (message) => warn(ctx, message),
  });
  seedRuntime(ctx, adapters, import.meta.url);
  if (loaded.ok) {
    hostLogOf(ctx).info(`适配器集合：${adapters.id}@${adapters.version}（${loaded.spec}）`);
  } else if (loaded.failure !== 'not-configured') {
    hostLogOf(ctx).warn(`适配器集合没生效（${loaded.failure}）：${loaded.detail}；先用默认集合`);
  }
  providePort(ctx, WORKBENCH_ADAPTERS, adapters);
  const adapterProblems = adapterContractProblems(adapters, ctx);
  for (const problem of adapterProblems) warn(ctx, `适配器契约：${problem}`);
  ctx.effect(() => () => adapters.data.dispose?.(), `${PLUGIN_ID}: 卸载时停掉数据侧的空闲回收`);
  const runtimeCommands = adapters.runtime.commands(ctx);
  const runtimeHealth = adapters.runtime.health(ctx);
  const libRunners =
    adapters.libs === undefined
      ? undefined
      : withLibRunners(adapters.libs, adapters.runtime.runners(ctx, adapters.data), ctx.logger);
  const capabilities = runtimeCapabilitiesOf(adapters, ctx);
  const runtimeProfile = adapters.runtime.profile?.(ctx) ?? null;
  const runtimeCheck = adapters.runtime.check;
  const host = assembleHostRoutes({
    ctx,
    facts,
    runtimes: runtimeHealth,
    running: runningVersionOf(import.meta.url),
    profile,
    runGit,
    adapters,
    resolution: resolved,
    loaded,
    adapterProblems,
    capabilities,
    runtimeProfile,
    profileDir,
    packageRoot: adapters.runtime.packageRoot(import.meta.url),
    hostActions,
  });
  let currentGates: HostGateReader | undefined;
  const tools = assembleHostToolScope({
    ctx,
    routes: host.routes,
    root: workbenchRoot(),
    flowAgents,
    gates: () => currentGates?.() ?? [],
  });
  const seat: HostSeat = assembleHostSeat({
    ctx,
    routes: host.routes,
    seam,
    adapters,
    probePort,
    profileDir,
    panelState,
    values,
    facts,
    surface: host.surface,
    libRunners,
    runtimeCommands,
    flowAgents,
    workbenchState,
    toolScope: tools.toolScope,
    settings: tools.settings,
    hostRoutes: host,
    hostActions,
    runtimeCheck,
    runtimeProfile,
    capabilities,
    bindGates: (reader) => {
      currentGates = reader;
    },
  });
  assembleHostEffects({
    ctx,
    routes: host.routes,
    facts,
    diagRecorder: host.diagRecorder,
    toolNames,
    seat,
    toolScope: tools.toolScope,
    closedReasonOf: tools.closedReasonOf,
    flowAgents,
    workbenchState,
  });
}
