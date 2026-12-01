import { resolveValue } from './expr.js';
import type { FlowHost } from './kit.js';
import { flowInto } from './into.js';
import type { FlowActionRegistry, FlowDefinition } from './types.js';
import type {
  LongTaskSnapshot,
  LongTaskStageContext,
  LongTaskTreeRegistry,
} from '../../contract/long-task/tree.js';

interface FlowPayload {
  readonly input?: unknown;
}

function payloadOf(value: unknown): FlowPayload {
  return typeof value === 'object' && value !== null
    ? (value as FlowPayload)
    : {};
}

function targetOf(flow: FlowDefinition, input: unknown): string {
  if (flow.target === undefined) return flow.id;
  const value = resolveValue(flow.target, { in: input, steps: {} });
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : flow.id;
}

/** 起一条流程的入参：注册表、流程、输入、工作区、动作与 flow host。 */
export interface StartFlowOptions {
  readonly runs: LongTaskTreeRegistry;
  readonly flow: FlowDefinition;
  readonly input: unknown;
  readonly workspace: string;
  readonly actions: FlowActionRegistry;
  readonly flowHost: FlowHost;
  readonly session?: string | undefined;
}

/**
 * 起一条流程长任务，返回当时的快照。
 * @param options 注册表、流程、输入、工作区、动作与 flow host。
 * @returns 新一趟的快照。
 */
export function startFlow(options: StartFlowOptions): LongTaskSnapshot {
  return options.runs.start({
    workspace: options.workspace,
    target: targetOf(options.flow, options.input),
    payload: { input: options.input },
    ...(options.session === undefined ? {} : { session: options.session }),
  });
}

/**
 * 把一条流程包成阶段执行体：flow 的步骤挂成这个阶段的子节点。
 * @param flow 要跑的流程。
 * @param actions 流程动作表。
 * @param flowHost 流程 host。
 * @returns 阶段执行体；失败会抛出，由阶段收尾。
 */
export function flowStageRun(
  flow: FlowDefinition,
  actions: FlowActionRegistry,
  flowHost: FlowHost,
): (ctx: LongTaskStageContext) => Promise<unknown> {
  return async (ctx) => {
    const result = await flowInto(ctx, flow, {
      actions,
      host: flowHost,
      input: payloadOf(ctx.payload).input,
      signal: ctx.signal,
      ...(ctx.session === undefined ? {} : { sessionId: ctx.session }),
    });
    if (result.status === 'failed') {
      throw result.error instanceof Error ? result.error : new Error('流程失败');
    }
    return result;
  };
}
