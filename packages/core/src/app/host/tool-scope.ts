import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { FLOW_CHILD_HIDDEN_TOOLS, flowChildHiddenNames, type createFlowAgentGateway } from '@/shared/api/host/flow/agent';
import type { UnitLifecycle } from '@/kernel/host/unit-lifecycle';
import { createMcpScope, registeredToolNames } from '@/shared/api/host/prompt/pack-scope';
import { createPresetScope } from '@/shared/api/host/prompt/preset-scope';
import { createClosedReasonOf } from '@/shared/api/host/tool/closed-tool-gate';
import { mountDiyPreset } from '@/shared/api/host/diy-preset/diy-preset-host';
import { mountModuleModels } from '@/shared/api/host/module/module-model';
import { mountWorkbenchSettings } from '@/shared/api/host/workbench/workbench-settings';
import { registerWorkshopSession } from '@/shared/api/host/workbench/workshop-session';

export type HostGateReader = () => ReturnType<UnitLifecycle['gates']>;

export interface HostToolScopeInput {
  readonly ctx: DshHostContext;
  readonly routes: RouteTable;
  readonly root: string;
  readonly flowAgents: ReturnType<typeof createFlowAgentGateway>;
  readonly gates: HostGateReader;
}

export function assembleHostToolScope(input: HostToolScopeInput) {
  const { ctx, routes, flowAgents } = input;
  const settings = mountWorkbenchSettings({ ctx, routes, root: input.root });
  mountModuleModels({ ctx, routes });
  mountDiyPreset({ ctx, routes, settings });
  registerWorkshopSession(ctx);
  const mcpScope = createMcpScope({ ctx, reapply: () => toolScope.reapply(), settings });
  const deniedNow = (context: ToolScopeContext): readonly string[] => {
    const gates = input.gates().flatMap((gate) => gate.deniedTools(context));
    if (context.session === null || !flowAgents.isChild(context.session)) {
      return [...new Set([...gates, ...mcpScope.denied(context)])];
    }
    const hidden = [...FLOW_CHILD_HIDDEN_TOOLS, ...flowChildHiddenNames(registeredToolNames(ctx))];
    return [...new Set([...gates, ...mcpScope.denied(context), ...hidden])];
  };
  const toolScope = createPresetScope({
    ctx,
    deniedTools: deniedNow,
    logger: ctx.logger,
  });
  const closedReasonOf = createClosedReasonOf({
    ctx,
    gates: input.gates,
  });
  return { settings, mcpScope, toolScope, closedReasonOf };
}

export type HostToolScope = ReturnType<typeof assembleHostToolScope>;
