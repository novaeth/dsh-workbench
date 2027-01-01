import type { LongTaskChildStage, LongTaskStageContext } from '../../contract/long-task/tree.js';
import type { PresentationIntervention } from '../../contract/long-task/presentation.js';
import { errorMessageOf } from '../../contract/guards.js';
import type { FlowHost } from './kit.js';
import { flowStepIdProblem } from './limits.js';
import type { FlowActionRegistry, FlowDefinition, FlowResult, FlowStepEvent } from './types.js';


export interface FlowIntoOptions {
  readonly actions: FlowActionRegistry;
  readonly host: FlowHost;
  readonly input?: unknown;
  readonly signal?: AbortSignal | undefined;
  readonly sessionId?: string | undefined;
}


export async function flowInto(
  parent: LongTaskStageContext | LongTaskChildStage,
  flow: FlowDefinition,
  options: FlowIntoOptions,
): Promise<FlowResult> {
  const nodes = new Map<string, LongTaskChildStage>();
  seed(parent, flow, '', nodes);
  const closed = new Set<string>();
  const attempts = new Map<string, number>();
  const closeCascade = (path: string): void => {
    closed.add(path);
    for (const key of nodes.keys()) {
      if (key.startsWith(path + '.')) closed.add(key);
    }
  };
  const skipPending = (under: string | null): void => {
    for (const [path, child] of nodes) {
      if (under === null) {
        if (path.includes('.')) continue;
      } else if (!path.startsWith(under + '.')) {
        continue;
      }
      if (closed.has(path)) continue;
      child.skip('流程没有走到这一步');
      closeCascade(path);
    }
  };
  const onStep = (event: FlowStepEvent): void => {
    const child = nodes.get(event.stepId);
    if (child === undefined) return;
    const current = attempts.get(event.stepId) ?? 1;
    if (event.attempt !== undefined && event.attempt > current) {
      child.retry();
      attempts.set(event.stepId, event.attempt);
    }
    if (event.message !== undefined && event.message !== '') child.log(event.message, event.links);
    if (event.status === 'running') {
      child.enter();
      return;
    }
    if (event.status === 'ok') {
      skipPending(event.stepId);
      child.done();
      closed.add(event.stepId);
      return;
    }
    if (event.status === 'skipped') {
      child.skip(event.message);
      closeCascade(event.stepId);
      return;
    }
    if (event.status === 'failed') {
      child.fail(event.message ?? event.title);
      closeCascade(event.stepId);
      return;
    }
    if (event.status === 'needs-human') {
      child.need(
        event.intervention ?? {
          title: event.message ?? event.title,
          hint: '回到会话里看看这一步发生了什么，或等它自己继续',
        },
      );
      return;
    }
    child.need(loginInterventionOf(event));
  };
  const sessionId = options.sessionId ?? parent.session;
  const result = await options.host.run({
    flow,
    input: options.input,
    actions: options.actions,
    signal: options.signal ?? parent.signal,
    runId: parent.runId + '/' + parent.id,
    workspace: parent.workspace,
    ...(parent.human === undefined ? {} : { human: parent.human }),
    ...(sessionId === undefined ? {} : { sessionId }),
    onStep,
  });
  if (result.status === 'failed') throw new Error(failureOf(result));
  if (result.status === 'ok') skipPending(null);
  return result;
}

function seed(
  owner: LongTaskStageContext | LongTaskChildStage,
  flow: FlowDefinition,
  prefix: string,
  nodes: Map<string, LongTaskChildStage>,
): void {
  for (const step of flow.steps) {
    const idProblem = flowStepIdProblem(step.id);
    if (idProblem !== undefined) throw new Error(idProblem);
    const path = prefix === '' ? step.id : prefix + '.' + step.id;
    const child = owner.child(step.id, step.title ?? step.id);
    nodes.set(path, child);
    if ('flow' in step) seed(child, step.flow, path, nodes);
  }
}

function loginInterventionOf(event: FlowStepEvent): PresentationIntervention {
  const url = event.loginUrl;
  return {
    title: event.message ?? event.title,
    ...(url === undefined || url === ''
      ? {}
      : { actions: [{ kind: 'open-url', url }] }),
  };
}

function failureOf(result: FlowResult): string {
  const message = errorMessageOf(result.error);
  if (message !== '') return message;
  if (result.failedStep !== undefined) return '流程失败在 ' + result.failedStep;
  return '流程失败';
}
