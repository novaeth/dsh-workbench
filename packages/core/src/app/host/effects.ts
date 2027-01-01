import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import type { DiagRecorder, RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { FactLog } from '@dsh-workbench/shared/host-internal/unit';
import { holdHostLock } from '@/shared/api/host/host/host-lock';
import { bindRosterFacts } from '@/shared/api/host/unit/unit-roster-facts';
import { toolResultEffectsOf } from '@/shared/api/host/tool/tool-result-effects';
import { createApprovalGate } from '@/shared/api/host/tool/approval-gate';
import { createContextInjector, installContextInject, type ContextInjector } from '@/shared/api/host/prompt/context-inject';
import { registerWorkbenchPriority } from '@/shared/api/host/workbench/workbench-priority';
import { registerWorkbenchEnvironment } from '@/shared/api/host/workbench/workbench-environment';
import { registerBootThemeGuard } from '@/shared/api/host/host/boot-theme-guard';
import { diyFlowPromptHost } from '@/modules/panels';
import { takeHeldNotices } from '@/shared/api/host/unit/notice';
import { registerFactStream } from '@/shared/api/host/host/events';
import { registerPanelState } from '@dsh-workbench/shared/host-internal/runtime';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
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

interface HostEffectEnv extends HostEffectsInput {
  readonly injector: ContextInjector;
}

export interface HostEffectEntry {
  readonly label: string;
  readonly run: (env: HostEffectEnv) => (() => void) | void;
}

export const HOST_EFFECTS: readonly HostEffectEntry[] = [
  {
    label: `${PLUGIN_ID}: 宿主运行时保留一把锁，自更新等它退出后才替换安装包`,
    run: ({ ctx }) => holdHostLock((message) => warn(ctx, message)),
  },
  {
    label: `${PLUGIN_ID}: 花名册变了就把清单那条事实记一笔（浏览器据此重读，不用刷新页面）`,
    run: ({ seat, facts }) => bindRosterFacts({ units: seat.units, bump: (names) => facts.bump(names) }),
  },
  {
    label: `${PLUGIN_ID}: 工具结果（事实归属 + 输出预算）`,
    run: ({ ctx, toolNames, seat, facts }) =>
      toolResultEffectsOf(ctx, {
        toolNames,
        unitsOfTool: seat.unitsOfTool,
        declaredFactsOf: (unit, call) => seat.lifecycle.declaredFactsOf(unit, call),
        facts,
        factsOfUnit: seat.factsOfUnit,
      }),
  },
  {
    label: `${PLUGIN_ID}: agent 的工具面按工作区收窄（创建时）`,
    run: ({ ctx, toolScope, seat }) => {
      const off = ctx.on?.('agent/created', (payload) => {
        toolScope.apply(payload?.agent);
        seat.pluginTools?.touch();
        return undefined;
      });
      return () => off?.();
    },
  },
  {
    label: `${PLUGIN_ID}: 每次装配前刷新插件命令面（装配期不改工具表：收窄只在注册期）`,
    run: ({ ctx, seat }) => {
      const off = ctx.on?.('system-prompt/assemble', async (_assembly, _context, next) => {
        seat.pluginTools?.touch();
        return next();
      });
      return () => off?.();
    },
  },
  {
    label: `${PLUGIN_ID}: 工作台工具优先（系统提示词段）`,
    run: ({ ctx, flowAgents }) => registerWorkbenchPriority(ctx, flowAgents.isChild),
  },
  {
    label: `${PLUGIN_ID}: DIY 流程入口（系统提示词段）`,
    run: ({ ctx, flowAgents }) => diyFlowPromptHost.register(ctx, flowAgents.isChild),
  },
  {
    label: `${PLUGIN_ID}: 运行环境（系统提示词段）`,
    run: ({ ctx, flowAgents }) => registerWorkbenchEnvironment(ctx, flowAgents.isChild),
  },
  {
    label: `${PLUGIN_ID}: 卸载时撤销工具面限制`,
    run: ({ toolScope }) => () => toolScope.disposeAll(),
  },
  {
    label: `${PLUGIN_ID}: 写操作的用户审批`,
    run: ({ ctx, seat, closedReasonOf, flowAgents }) => {
      const off = ctx.on?.(
        'tools/pre-execute',
        createApprovalGate({
          ctx,
          toolOf: (name) => seat.unitsOfTool().get(name),
          faceOf: (unit) => seat.lifecycle.mountedOf(unit)?.result,
          declaredNotes: seat.declaredNoteTools,
          deniedReasonOf: closedReasonOf,
          isFlowChild: flowAgents.isChild,
        }),
      );
      return () => off?.();
    },
  },
  {
    label: `${PLUGIN_ID}: 对话引用注入`,
    run: ({ ctx, injector, toolScope, workbenchState }) =>
      installContextInject({
        ctx,
        injector,
        apply: (agent) => toolScope.apply(agent),
        held: (agentId) => [...workbenchState.held.take(agentId), ...takeHeldNotices(agentId, hostRuntimeOf(ctx).heldNotices)],
      }),
  },
  {
    label: `${PLUGIN_ID}: 变更流`,
    run: ({ ctx, facts }) => registerFactStream(ctx, facts),
  },
  {
    label: `${PLUGIN_ID}: 面板运行态上报（浏览器半侧报自己的取数与渲染完成）`,
    run: ({ ctx, seat, diagRecorder }) => registerPanelState(ctx, seat.panelState, diagRecorder),
  },
  {
    label: `${PLUGIN_ID}: DIY 的两族键（用户按的）`,
    run: ({ ctx, facts, diagRecorder, workbenchState }) =>
      registerDiyActs(ctx, { bump: (names) => facts.bump(names) }, workbenchState.held, diagRecorder),
  },
  {
    label: `${PLUGIN_ID}: HTTP 投影`,
    run: ({ ctx, routes, diagRecorder }) => registerApi(ctx, routes, diagRecorder),
  },
  {
    label: `${PLUGIN_ID}: 启动主题兜底（boot HTML 注入防闪烁脚本）`,
    run: ({ ctx }) => registerBootThemeGuard(ctx),
  },
];

export function assembleHostEffects(input: HostEffectsInput) {
  const injector = createContextInjector({ logger: input.ctx.logger, renderers: input.seat.renderers });
  const env: HostEffectEnv = { ...input, injector };
  for (const entry of HOST_EFFECTS) {
    input.ctx.effect(() => {
      const off = entry.run(env);
      return () => off?.();
    }, entry.label);
  }
  return { injector };
}
