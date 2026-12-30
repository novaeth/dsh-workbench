import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { type McpToolsPort } from '@dsh-workbench/shared/host-internal/adapters';
import { MCP_TOOLS_SERVICE, TOOLBOX_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { type ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { portOf, providePort } from '@/kernel/host/host-ports';
import { createMcpPacks, type McpPacks } from './mcp-packs';
import type { WorkbenchSettingsStore } from '../workbench/workbench-settings';

interface ToolRegistryView {
  view(scope?: unknown): { readonly knownNames?: ReadonlySet<string> };
}

export function registeredToolNames(ctx: DshHostContext, scope?: unknown): readonly string[] {
  const registry = ctx.get('tools') as unknown as ToolRegistryView | undefined;
  if (registry === undefined) return [];
  try {
    return [...(registry.view(scope).knownNames ?? [])];
  } catch {
    return [];
  }
}

export interface McpScope {
  denied(context: ToolScopeContext): readonly string[];
}

function openMatcher(ctx: DshHostContext, context: ToolScopeContext): (pack: string) => boolean {
  const box = portOf(ctx, TOOLBOX_SERVICE);
  if (box === undefined) return () => true;
  const open = box.packsOf(context.session, context.preset);
  return (pack) => open.has(pack);
}

function deniedFor(ctx: DshHostContext, packs: McpPacks, context: ToolScopeContext): readonly string[] {
  return packs.deniedFor(openMatcher(ctx, context));
}

export function createMcpScope(options: {
  readonly ctx: DshHostContext;
  readonly reapply: () => void;
  readonly settings: WorkbenchSettingsStore;
}): McpScope {
  const { ctx, reapply, settings } = options;
  const enabled = (): boolean => settings.read().mcpOnDemand;
  const packs = createMcpPacks();
  const port: McpToolsPort = { servers: () => (enabled() ? packs.servers() : []) };
  providePort(ctx, MCP_TOOLS_SERVICE, port);
  ctx.effect(() => settings.watch(() => reapply()), 'dsh-workbench: MCP 按需加载开关一变就重算工具面');
  const refresh = (context?: ToolScopeContext): void => {
    packs.observeNames(registeredToolNames(ctx, context?.scope));
  };

  return {
    denied(context) {
      if (!enabled()) return [];
      refresh(context);
      return deniedFor(ctx, packs, context);
    },
  };
}
