import type {
  LongTaskChildStage,
  LongTaskNeedHandlers,
  LongTaskStageContext,
  LongTaskStageEvent,
} from '../../../contract/long-task/tree.js';
import type {
  PresentationArtifact as LongTaskArtifact,
  PresentationIntervention,
  PresentationLink,
} from '../../../contract/long-task/presentation.js';
import { interventionHasBody } from '../../../contract/long-task/presentation.js';
import { createLifetime } from '../../../lib/lifetime.js';
import { epochOf } from '../../runtime/time.js';
import { derive, hasFailedChild, hasOpenChild, statusOf } from './derive.js';
import { activeWait, clearWait, clearWaits, portOf } from './waiting.js';
import { assertLocalId, assertTitle, isTerminal, type TreeHost, type TreeNode, type TreeRun } from './types.js';

export function writerOf<S>(host: TreeHost<S>, run: TreeRun<S>, node: TreeNode, guard: () => void) {
  return {
    log: (text: string, links?: readonly PresentationLink[]): void => {
      guard();
      event(host, run, node, 'log', text, links);
    },
    warn: (text: string, links?: readonly PresentationLink[]): void => {
      guard();
      event(host, run, node, 'warning', text, links);
    },
    artifact: (item: LongTaskArtifact): void => {
      guard();
      node.artifacts.push(item);
      host.changed(run, node);
    },
    link: (item: PresentationLink): void => {
      guard();
      node.links.push(item);
      host.changed(run, node);
    },
    need: (intervention: PresentationIntervention, handlers?: LongTaskNeedHandlers): void => {
      guard();
      needNode(host, run, node, intervention, handlers);
    },
    skip: (reason?: string): void => {
      guard();
      skipNode(host, run, node, reason);
    },
    child: (id: string, title: string): LongTaskChildStage => {
      guard();
      return addChild(host, run, node, id, title);
    },
  };
}

function stageBaseOf<S>(run: TreeRun<S>, node: TreeNode) {
  return {
    id: node.id,
    title: node.title,
    workspace: run.workspace,
    runId: run.id,
    ...(run.session === undefined ? {} : { session: run.session }),
    signal: run.controller.signal,
  };
}

export function makeContext<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
): { ctx: LongTaskStageContext<S>; close: () => void } {
  const lifetime = createLifetime();
  const guard = (): void => {
    if (lifetime.disposed) throw new Error('阶段已经结束，不能再写');
    if (isTerminal(node.own)) throw new Error('阶段已经结束，不能再写');
  };
  const ctx: LongTaskStageContext<S> = {
    ...stageBaseOf(run, node),
    payload: run.payload,
    attempt: node.attempt,
    state: run.state,
    results: run.results,
    human: portOf(host, run, node.id),
    ...writerOf(host, run, node, guard),
  };
  return {
    ctx,
    close: () => {
      lifetime.dispose();
    },
  };
}

function event<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  kind: LongTaskStageEvent['kind'],
  text: string,
  links?: readonly PresentationLink[],
): void {
  if (isTerminal(node.own)) throw new Error('阶段已经结束，不能再写');
  const at = host.now();
  node.events.push({
    at,
    kind,
    text,
    ...(links === undefined || links.length === 0 ? {} : { links }),
  });
  if (node.startedAt === undefined) node.startedAt = at;
  if (activeWait(node)) {
    host.changed(run, node);
    return;
  }
  if (node.own === 'pending' || node.own === 'waiting') node.own = 'running';
  if (node.own === 'running') {
    node.intervention = undefined;
    node.handlers = undefined;
  }
  host.changed(run, node);
}

function needNode<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  intervention: PresentationIntervention,
  handlers?: LongTaskNeedHandlers,
): void {
  if (isTerminal(node.own)) throw new Error('阶段已经结束，不能再要人处理');
  if (activeWait(node)) throw new Error('阶段正在等待，不能再要人处理');
  if (!interventionHasBody(intervention)) {
    throw new Error('要人处理时至少要给 hint、actions、fields 之一，否则人没法处理');
  }
  const at = host.now();
  if (node.startedAt === undefined) node.startedAt = at;
  node.own = 'waiting';
  node.intervention = intervention;
  node.handlers = handlers;
  host.changed(run, node);
}

export function finishNode(node: TreeNode, own: 'done' | 'failed' | 'skipped' | 'stopped', at: string): void {
  clearWait(node);
  node.own = own;
  node.endedAt = at;
  node.intervention = undefined;
  node.handlers = undefined;
}

function skipNode<S>(host: TreeHost<S>, run: TreeRun<S>, node: TreeNode, reason?: string): void {
  if (isTerminal(node.own)) throw new Error('阶段已经结束，不能再跳过');
  if (activeWait(node)) throw new Error('阶段正在等待，不能跳过');
  if (hasFailedChild(node)) throw new Error('子阶段已经失败，不能把父阶段标成跳过');
  finishNode(node, 'skipped', host.now());
  if (reason !== undefined && reason.trim() !== '') {
    node.events.push({ at: node.endedAt ?? host.now(), kind: 'log', text: reason });
  }
  for (const child of node.children) markSkipped(host, child);
  host.changed(run, node);
}

function markSkipped<S>(host: TreeHost<S>, node: TreeNode): void {
  if (isTerminal(node.own)) return;
  finishNode(node, 'skipped', host.now());
  for (const child of node.children) markSkipped(host, child);
}

function addChild<S>(host: TreeHost<S>, run: TreeRun<S>, parent: TreeNode, id: string, title: string): LongTaskChildStage {
  if (isTerminal(parent.own)) throw new Error('父阶段已经结束，不能再挂子阶段');
  if (activeWait(parent)) throw new Error('父阶段正在等待，不能再挂子阶段');
  assertLocalId(id, '子阶段');
  assertTitle(title, '子阶段 ' + id);
  const full = parent.id + '.' + id;
  if (parent.children.some((child) => child.id === full)) {
    throw new Error('子阶段 id 重复：' + full);
  }
  const child: TreeNode = {
    id: full,
    title,
    own: 'pending',
    attempt: 1,
    events: [],
    artifacts: [],
    links: [],
    children: [],
  };
  parent.children.push(child);
  host.changed(run, child);
  return childHandle(host, run, child);
}

function childHandle<S>(host: TreeHost<S>, run: TreeRun<S>, node: TreeNode): LongTaskChildStage {
  const guard = (): void => {
    if (isTerminal(node.own)) throw new Error('子阶段已经结束，不能再写');
  };
  return {
    ...stageBaseOf(run, node),
    human: portOf(host, run, node.id),
    enter: () => {
      guard();
      if (activeWait(node)) return;
      if (node.own === 'pending' || node.own === 'waiting') {
        node.own = 'running';
        node.intervention = undefined;
        node.handlers = undefined;
        if (node.startedAt === undefined) node.startedAt = host.now();
        host.changed(run, node);
      }
    },
    ...writerOf(host, run, node, guard),
    done: (output) => {
      guard();
      clearWait(node);
      if (hasOpenChild(node)) {
        failNode(host, run, node, '子阶段还没结束，就把这一步标成完成了');
        return;
      }
      if (output?.artifacts !== undefined) node.artifacts.push(...output.artifacts);
      if (output?.links !== undefined) node.links.push(...output.links);
      finishNode(node, 'done', host.now());
      host.changed(run, node);
    },
    fail: (why) => {
      guard();
      failNode(host, run, node, why);
    },
    retry: () => {
      if (activeWait(node)) return;
      if (node.own === 'stopped') throw new Error('已经停下的阶段不能重试');
      resetForRetry(node);
      node.attempt += 1;
      node.events.push({
        at: host.now(),
        kind: 'warning',
        text: '第 ' + String(node.attempt) + ' 次',
      });
      host.changed(run, node);
    },
  };
}

export function resetForRetry(node: TreeNode): void {
  clearWaits(node.children);
  node.children.length = 0;
  node.artifacts.length = 0;
  node.links.length = 0;
  clearPresentation(node);
  node.own = 'running';
}

function clearPresentation(node: TreeNode): void {
  node.intervention = undefined;
  node.handlers = undefined;
}

function closeNode<S>(
  host: TreeHost<S>,
  run: TreeRun<S>,
  node: TreeNode,
  own: 'failed' | 'stopped',
  why?: string,
): void {
  clearWaits([node]);
  finishNode(node, own, host.now());
  if (why !== undefined) node.why = why;
  host.changed(run, node);
}

export function failNode<S>(host: TreeHost<S>, run: TreeRun<S>, node: TreeNode, why: string): void {
  closeNode(host, run, node, 'failed', why);
}

export function stopNode<S>(host: TreeHost<S>, run: TreeRun<S>, node: TreeNode): void {
  closeNode(host, run, node, 'stopped');
}

export function settle<S>(host: TreeHost<S>, run: TreeRun<S>): void {
  if (run.settled) return;
  run.settled = true;
  if (run.stopping) {
    stopActive(host, run.stages);
    run.status = 'stopped';
  } else {
    run.status = statusOf(run);
  }
  clearWaits(run.stages);
  run.settledAt = epochOf(host.now());
  run.at = host.now();
  host.notify(run, 'settle');
}

function stopActive<S>(host: TreeHost<S>, nodes: readonly TreeNode[]): void {
  for (const node of nodes) {
    clearWait(node);
    const state = derive(node);
    if (state === 'running' || state === 'waiting') {
      finishNode(node, 'stopped', host.now());
    }
    stopActive(host, node.children);
  }
}