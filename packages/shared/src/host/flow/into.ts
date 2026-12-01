import type { LongTaskChildStage, LongTaskStageContext } from '../../contract/long-task/tree.js';
import type { PresentationIntervention, PresentationLink } from '../../contract/long-task/presentation.js';
import type { FlowHost } from './kit.js';
import type { FlowActionRegistry, FlowDefinition, FlowResult, FlowStepEvent } from './types.js';

/** 桥的入参：动作表、流程 host、流程输入、取消信号与会话覆盖。 */
export interface FlowIntoOptions {
  readonly actions: FlowActionRegistry;
  readonly host: FlowHost;
  readonly input?: unknown;
  readonly signal?: AbortSignal | undefined;
  readonly sessionId?: string | undefined;
}

/**
 * 把一条流程挂到当前阶段：先按定义铺成 pending 子阶段，再让流程事件推进它们。
 * 一个阶段直接挂一条流程；要挂两条，先用 ctx.child 建一个子组，再对子组调桥。
 * @param parent 当前阶段，或它下面的子组。
 * @param flow 要跑的流程。
 * @param options 动作表、流程 host 与输入。
 * @returns 流程结果；失败会抛出，由父阶段收尾。
 */
export async function flowInto(
  parent: LongTaskStageContext | LongTaskChildStage,
  flow: FlowDefinition,
  options: FlowIntoOptions,
): Promise<FlowResult> {
  const nodes = new Map<string, LongTaskChildStage>();
  seed(parent, flow, '', nodes);
  const closed = new Set<string>();
  const attempts = new Map<string, number>();
  const seenLinks = new Map<string, Set<string>>();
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
    if (event.message !== undefined && event.message !== '') child.log(event.message);
    addLinks(child, event.stepId, event.links, seenLinks);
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
      child.need(event.intervention ?? { title: event.message ?? event.title });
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
    if (step.id.includes('.')) throw new Error('流程步骤 id 不能含 .：' + step.id);
    const path = prefix === '' ? step.id : prefix + '.' + step.id;
    const child = owner.child(step.id, step.title ?? step.id);
    nodes.set(path, child);
    if ('flow' in step) seed(child, step.flow, path, nodes);
  }
}

function addLinks(
  child: LongTaskChildStage,
  path: string,
  links: readonly PresentationLink[] | undefined,
  seen: Map<string, Set<string>>,
): void {
  if (links === undefined || links.length === 0) return;
  let keys = seen.get(path);
  if (keys === undefined) {
    keys = new Set<string>();
    seen.set(path, keys);
  }
  for (const link of links) {
    const key = link.href + '\u0000' + link.text;
    if (keys.has(key)) continue;
    keys.add(key);
    child.link(link);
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
  if (result.error instanceof Error && result.error.message !== '') return result.error.message;
  if (result.failedStep !== undefined) return '流程失败在 ' + result.failedStep;
  return '流程失败';
}
