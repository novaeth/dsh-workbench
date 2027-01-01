import type { DshHostContext, DshToolDefinition, DshToolRegistry } from '@dsh-workbench/shared/host-internal/dsh';
import { portOf } from '@/kernel/host/host-ports';
import { TOOL_NAMES_SERVICE, toolNameLedgerOf } from '@/kernel/host/tool-output-budget';
import type { AnyPanelsToolDescriptor, PanelsToolDescriptor } from './tool-descriptor';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export function toolRegistryOf(ctx: DshHostContext, skip: string): DshToolRegistry | undefined {
  const tools = ctx.get('tools') as DshToolRegistry | undefined;
  if (tools === undefined) {
    hostLogOf(ctx).info(`没有 tools 服务，${skip}`);
    return undefined;
  }
  const names = toolNameLedgerOf(portOf(ctx, TOOL_NAMES_SERVICE));
  if (names === undefined) return tools;
  return {
    register(definition) {
      const dispose = tools.register(definition);
      names.add(definition.name);
      return dispose;
    },
  };
}

export function registerDefinitions(
  tools: DshToolRegistry,
  definitions: readonly DshToolDefinition[],
): Array<() => void> {
  return definitions.map((definition) => tools.register(definition));
}

export function withToolRegistry(
  ctx: DshHostContext,
  skip: string,
  apply: (tools: DshToolRegistry) => Array<() => void>,
): Array<() => void> {
  const tools = toolRegistryOf(ctx, skip);
  return tools === undefined ? [] : apply(tools);
}

export function registerTools(
  ctx: DshHostContext,
  skip: string,
  definitions: readonly DshToolDefinition[],
): Array<() => void> {
  return withToolRegistry(ctx, skip, (tools) => registerDefinitions(tools, definitions));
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

export function panelsToolDefinitionOf<Runtime>(
  descriptor: PanelsToolDescriptor<Runtime>,
  runtime: Runtime,
): DshToolDefinition {
  return {
    name: descriptor.name,
    description:
      typeof descriptor.description === 'function' ? descriptor.description(runtime) : descriptor.description,
    parameters:
      typeof descriptor.parameters === 'function' ? descriptor.parameters(runtime) : descriptor.parameters,
    output: descriptor.output,
    async execute(raw: unknown, exec) {
      return descriptor.execute(raw, exec, runtime);
    },
  };
}

export function readOnlyPanelsToolOf<Runtime>(
  descriptor: Omit<PanelsToolDescriptor<Runtime>, 'writes' | 'parameters'>,
): PanelsToolDescriptor<Runtime> {
  return {
    ...descriptor,
    writes: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  };
}

export function panelsToolDefinitionsOf<Runtime>(
  descriptors: readonly PanelsToolDescriptor<Runtime>[],
  runtime: Runtime,
): DshToolDefinition[] {
  return descriptors.map((descriptor) => panelsToolDefinitionOf(descriptor, runtime));
}

export interface ToolFamilySpec<Runtime, Deps> {
  readonly descriptors: readonly PanelsToolDescriptor<Runtime>[];
  readonly runtimeOf: (ctx: DshHostContext, deps: Deps) => Runtime;
}

export interface ErasedToolFamily<Deps> {
  readonly descriptors: readonly AnyPanelsToolDescriptor[];
  readonly definitionsOf: (ctx: DshHostContext, deps: Deps) => readonly DshToolDefinition[];
}

export function defineFamily<Runtime, Deps>(spec: ToolFamilySpec<Runtime, Deps>): ErasedToolFamily<Deps> {
  return {
    descriptors: spec.descriptors,
    definitionsOf: (ctx, deps) => panelsToolDefinitionsOf(spec.descriptors, spec.runtimeOf(ctx, deps)),
  };
}

export function objectSchemaOf(
  properties: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { type: 'object', properties, ...extra };
}
