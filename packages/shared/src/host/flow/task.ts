import { flowTargetOf } from './cursor.js';
import type { FlowHost } from './kit.js';
import { flowInto } from './into.js';
import type { FlowActionRegistry, FlowDefinition } from './types.js';
import type {
  LongTaskSnapshot,
  LongTaskStageContext,
  LongTaskTreeRegistry,
} from '../../contract/long-task/tree.js';
import { looseRecordOrUndefined } from '../../contract/guards.js';

interface FlowPayload {
  readonly input?: unknown;
}

function payloadOf(value: unknown): FlowPayload {
  return looseRecordOrUndefined(value) === undefined ? {} : (value as FlowPayload);
}


export interface StartFlowOptions {
  readonly runs: LongTaskTreeRegistry;
  readonly flow: FlowDefinition;
  readonly input: unknown;
  readonly workspace: string;
  readonly actions: FlowActionRegistry;
  readonly flowHost: FlowHost;
  readonly session?: string | undefined;
}


export function startFlow(options: StartFlowOptions): LongTaskSnapshot {
  return options.runs.start({
    workspace: options.workspace,
    target: flowTargetOf(options.flow, { in: options.input, steps: {} }),
    payload: { input: options.input },
    ...(options.session === undefined ? {} : { session: options.session }),
  });
}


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
