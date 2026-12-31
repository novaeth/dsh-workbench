import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import type { DiagRecorder, RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { FactLog } from '@dsh-workbench/shared/host-internal/unit';
import { holdHostLock } from '@/shared/api/host/host/host-lock';
import { bindRosterFacts } from '@/shared/api/host/unit/unit-roster-facts';
import { installToolResultEffects } from '@/shared/api/host/tool/tool-result-effects';
import { createApprovalGate } from '@/shared/api/host/tool/approval-gate';
import { createContextInjector, installContextInject } from '@/shared/api/host/prompt/context-inject';
import { registerWorkbenchPriority } from '@/shared/api/host/workbench/workbench-priority';
import { registerWorkbenchEnvironment } from '@/shared/api/host/workbench/workbench-environment';
import { diyFlowPromptHost } from '@/modules/panels';
import { takeHeldNotices } from '@/shared/api/host/diy/diy-debug-act';
import { registerFactStream } from '@/shared/api/host/host/events';
import { registerPanelState } from '@dsh-workbench/shared/host-internal/runtime';
import { registerDiyActs } from '@/shared/api/host/diy/diy-acts';
import { registerApi } from '@dsh-workbench/shared/host-internal/runtime';
import { warn } from '@/shared/api/host/host/host-args';
import type { HostSeat } from './seat';
import type { HostToolScope } from './tool-scope';

export interface HostEffectsInput {
  readonly ctx: DshHostContext;
  readonly routes: RouteTable;
  readonly facts: FactLog;
  readonly diagRecorder: DiagRecorder;
  readonly toolNames: ReturnType<typeof import('@/shared/api/host/tool/tool-result-effects').provideToolNames>;
  readonly seat: HostSeat;
  readonly toolScope: HostToolScope['toolScope'];
  readonly closedReasonOf: HostToolScope['closedReasonOf'];
  readonly flowAgents: ReturnType<typeof import('@/shared/api/host/flow/agent').createFlowAgentGateway>;
  readonly workbenchState: ReturnType<typeof import('@/modules/panels').workbenchStateHost.mount>;
}

export function assembleHostEffects(input: HostEffectsInput) {
  const { ctx, routes, facts, diagRecorder, toolNames, seat, toolScope, closedReasonOf } = input;
  const { lifecycle, unitsOfTool, factsOfUnit, declaredNoteTools, renderers, panelState, pluginTools, units } = seat;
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
  ctx.effect(() => registerWorkbenchPriority(ctx, input.flowAgents.isChild), `${PLUGIN_ID}: 工作台工具优先（系统提示词段）`);
  ctx.effect(() => diyFlowPromptHost.register(ctx, input.flowAgents.isChild), `${PLUGIN_ID}: DIY 流程入口（系统提示词段）`);
  ctx.effect(() => registerWorkbenchEnvironment(ctx, input.flowAgents.isChild), `${PLUGIN_ID}: 运行环境（系统提示词段）`);
  ctx.effect(() => () => toolScope.disposeAll(), `${PLUGIN_ID}: 卸载时撤销工具面限制`);
  ctx.effect(() => {
    const off = ctx.on?.(
      'tools/pre-execute',
      createApprovalGate({
        ctx,
        toolOf: (name) => unitsOfTool().get(name),
        faceOf: (unit) => lifecycle.mountedOf(unit)?.result,
        declaredNotes: declaredNoteTools,
        deniedReasonOf: closedReasonOf,
        isFlowChild: input.flowAgents.isChild,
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
        held: (agentId) => [...input.workbenchState.held.take(agentId), ...takeHeldNotices(agentId)],
      }),
    `${PLUGIN_ID}: 对话引用注入`,
  );
  ctx.effect(() => registerFactStream(ctx, facts), `${PLUGIN_ID}: 变更流`);
  ctx.effect(() => registerPanelState(ctx, panelState, diagRecorder), `${PLUGIN_ID}: 面板运行态上报（浏览器半侧报自己的取数与渲染完成）`);
  ctx.effect(
    () => registerDiyActs(ctx, { bump: (names) => facts.bump(names) }, diagRecorder, input.workbenchState.held),
    `${PLUGIN_ID}: DIY 的两族键（用户按的）`,
  );
  ctx.effect(() => registerApi(ctx, routes, diagRecorder), `${PLUGIN_ID}: HTTP 投影`);
  return { injector };
}
