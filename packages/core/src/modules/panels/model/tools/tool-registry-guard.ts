import type { DshHostContext, DshToolDefinition, DshToolRegistry } from '@dsh-workbench/shared/host';
import { TOOL_NAMES_SERVICE, toolNameLedgerOf } from '@/kernel/host/tool-output-budget';

export function toolRegistryOf(ctx: DshHostContext, skip: string): DshToolRegistry | undefined {
  const tools = ctx.get('tools') as DshToolRegistry | undefined;
  if (tools === undefined) {
    ctx.logger?.info?.(`[dsh-workbench] 没有 tools 服务，${skip}`);
    return undefined;
  }
  const names = toolNameLedgerOf(ctx.get(TOOL_NAMES_SERVICE));
  if (names === undefined) return tools;
  return {
    register(definition) {
      // 同名重复注册不在插件里接管：那要跨代记 dispose，正是 2.4 禁止的总线。
      // 生命周期正确时旧实例已由自己的 ctx.effect 注销；不正确就让宿主 tools 抛错。
      const dispose = tools.register(definition);
      names.add(definition.name);
      return dispose;
    },
  };
}

export function registerTools(
  ctx: DshHostContext,
  skip: string,
  definitions: readonly DshToolDefinition[],
): Array<() => void> {
  const tools = toolRegistryOf(ctx, skip);
  if (tools === undefined) return [];
  return definitions.map((definition) => tools.register(definition));
}

export function readOnlyToolOf(
  name: string,
  description: string,
  output: DshToolDefinition['output'],
  execute: DshToolDefinition['execute'],
  properties: Record<string, unknown> = {},
): DshToolDefinition {
  return {
    name,
    description,
    parameters: { type: 'object', properties, additionalProperties: false },
    output,
    execute,
  };
}

export function objectSchemaOf(
  properties: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { type: 'object', properties, ...extra };
}
