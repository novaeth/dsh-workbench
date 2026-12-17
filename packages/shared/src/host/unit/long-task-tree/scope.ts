import type {
  LongTaskChildStage,
  LongTaskNeedHandlers,
  LongTaskStageContext,
  LongTaskStageEvent,
} from '../../../contract/long-task/tree.js';
import type { PresentationArtifact as LongTaskArtifact, PresentationIntervention, PresentationLink } from '../../../contract/long-task/presentation.js';
import { interventionHasBody } from '../../../contract/long-task/presentation.js';
import { assertLocalId, assertTitle, isTerminal, type TreeNode, type TreeRun } from './types.js';
import { TreeEngineWait } from './waiting.js';

export abstract class TreeEngineScope<S> extends TreeEngineWait<S> {
  protected writerOf(run: TreeRun<S>, node: TreeNode, guard: () => void) {
    return {
      log: (text: string, links?: readonly PresentationLink[]): void => {
        guard();
        this.event(run, node, 'log', text, links);
      },
      warn: (text: string, links?: readonly PresentationLink[]): void => {
        guard();
        this.event(run, node, 'warning', text, links);
      },
      artifact: (item: LongTaskArtifact): void => {
        guard();
        node.artifacts.push(item);
        this.changed(run, node);
      },
      link: (item: PresentationLink): void => {
        guard();
        node.links.push(item);
        this.changed(run, node);
      },
      need: (intervention: PresentationIntervention, handlers?: LongTaskNeedHandlers): void => {
        guard();
        this.needNode(run, node, intervention, handlers);
      },
      skip: (reason?: string): void => {
        guard();
        this.skipNode(run, node, reason);
      },
      child: (id: string, title: string): LongTaskChildStage => {
        guard();
        return this.addChild(run, node, id, title);
      },
    };
  }

  protected stageBaseOf(run: TreeRun<S>, node: TreeNode) {
    return {
      id: node.id,
      title: node.title,
      workspace: run.workspace,
      runId: run.id,
      ...(run.session === undefined ? {} : { session: run.session }),
      signal: run.controller.signal,
    };
  }

  protected makeContext(
    run: TreeRun<S>,
    node: TreeNode,
  ): { ctx: LongTaskStageContext<S>; close: () => void } {
    let closed = false;
    const guard = (): void => {
      if (closed) throw new Error('阶段已经结束，不能再写');
      if (isTerminal(node.own)) throw new Error('阶段已经收尾，不能再写');
    };
    const ctx: LongTaskStageContext<S> = {
      ...this.stageBaseOf(run, node),
      payload: run.payload,
      attempt: node.attempt,
      state: run.state,
      results: run.results,
      human: this.portOf(run, node.id),
      ...this.writerOf(run, node, guard),
    };
    return {
      ctx,
      close: () => {
        closed = true;
      },
    };
  }

  protected event(
    run: TreeRun<S>,
    node: TreeNode,
    kind: LongTaskStageEvent['kind'],
    text: string,
    links?: readonly PresentationLink[],
  ): void {
    if (isTerminal(node.own)) throw new Error('阶段已经收尾，不能再写');
    const at = this.now();
    node.events.push({
      at,
      kind,
      text,
      ...(links === undefined || links.length === 0 ? {} : { links }),
    });
    if (node.startedAt === undefined) node.startedAt = at;
    if (this.activeWait(node)) {
      this.changed(run, node);
      return;
    }
    if (node.own === 'pending' || node.own === 'waiting') node.own = 'running';
    if (node.own === 'running') {
      node.intervention = undefined;
      node.handlers = undefined;
    }
        this.changed(run, node);
  }

  protected needNode(
    run: TreeRun<S>,
    node: TreeNode,
    intervention: PresentationIntervention,
    handlers?: LongTaskNeedHandlers,
  ): void {
    if (isTerminal(node.own)) throw new Error('阶段已经收尾，不能再要人处理');
    if (this.activeWait(node)) throw new Error('阶段正在等待，不能再要人处理');
    if (!interventionHasBody(intervention)) {
      throw new Error('要人处理时至少要给 hint、actions、fields 之一，否则人没法处理');
    }
    const at = this.now();
    if (node.startedAt === undefined) node.startedAt = at;
    node.own = 'waiting';
    node.intervention = intervention;
    node.handlers = handlers;
        this.changed(run, node);
  }

  protected skipNode(run: TreeRun<S>, node: TreeNode, reason?: string): void {
    if (isTerminal(node.own)) throw new Error('阶段已经收尾，不能再跳过');
    if (this.activeWait(node)) throw new Error('阶段正在等待，不能跳过');
    if (this.hasFailedChild(node)) throw new Error('子阶段已经失败，不能把父阶段标成跳过');
    node.own = 'skipped';
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
    if (reason !== undefined && reason.trim() !== '') {
      node.events.push({ at: node.endedAt, kind: 'log', text: reason });
    }
    for (const child of node.children) this.markSkipped(child);
        this.changed(run, node);
  }

  protected markSkipped(node: TreeNode): void {
    if (isTerminal(node.own)) return;
    this.clearWait(node);
    node.own = 'skipped';
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
    for (const child of node.children) this.markSkipped(child);
  }

  protected addChild(run: TreeRun<S>, parent: TreeNode, id: string, title: string): LongTaskChildStage {
    if (isTerminal(parent.own)) throw new Error('父阶段已经收尾，不能再挂子阶段');
    if (this.activeWait(parent)) throw new Error('父阶段正在等待，不能再挂子阶段');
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
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', child.id);
    return this.childHandle(run, child);
  }

  protected childHandle(run: TreeRun<S>, node: TreeNode): LongTaskChildStage {
    const guard = (): void => {
      if (isTerminal(node.own)) throw new Error('子阶段已经收尾，不能再写');
    };
    return {
      ...this.stageBaseOf(run, node),
      human: this.portOf(run, node.id),
      enter: () => {
        guard();
        if (this.activeWait(node)) return;
        if (node.own === 'pending' || node.own === 'waiting') {
          node.own = 'running';
          node.intervention = undefined;
          node.handlers = undefined;
          if (node.startedAt === undefined) node.startedAt = this.now();
        this.changed(run, node);
        }
      },
      ...this.writerOf(run, node, guard),
      done: (output) => {
        guard();
        this.clearWait(node);
        if (this.hasOpenChild(node)) {
          this.failNode(run, node, '子阶段还没收尾，就把这一步标成完成了');
          return;
        }
        if (output?.artifacts !== undefined) node.artifacts.push(...output.artifacts);
        if (output?.links !== undefined) node.links.push(...output.links);
        node.own = 'done';
        node.endedAt = this.now();
        node.intervention = undefined;
        node.handlers = undefined;
        this.changed(run, node);
      },
      fail: (why) => {
        guard();
        this.failNode(run, node, why);
      },
      retry: () => {
        if (this.activeWait(node)) return;
        if (node.own === 'stopped') throw new Error('已经停下的阶段不能重试');
        this.resetForRetry(node);
        node.attempt += 1;
        node.events.push({
          at: this.now(),
          kind: 'warning',
          text: '第 ' + String(node.attempt) + ' 次',
        });
        this.changed(run, node);
      },
    };
  }

  protected resetForRetry(node: TreeNode): void {
    this.clearWaits(node.children);
    node.children.length = 0;
    node.artifacts.length = 0;
    node.links.length = 0;
    node.intervention = undefined;
    node.handlers = undefined;
    node.own = 'running';
  }
}
