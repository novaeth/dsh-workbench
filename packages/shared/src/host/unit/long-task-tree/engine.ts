import type {
  LongTaskSnapshot,
  LongTaskStageState,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
  LongTaskTreeStart,
} from '../../../contract/long-task/tree.js';
import type { HumanWaitProbeResult } from '../../../contract/long-task/wait.js';
import { messageOf } from '../../../contract/guards.js';
import { epochOf } from '../../runtime/time.js';
import { TreeEngineSettle } from './settle.js';
import {
  emptyWaitStats,
  findNode,
  resolveSpecs,
  type LongTaskTreeOptions,
  type TreeNode,
  type TreeRun,
} from './types.js';

export class TreeEngine<S> extends TreeEngineSettle<S> implements LongTaskTreeRegistry<S> {
  start(options: LongTaskTreeStart): LongTaskSnapshot {
    if (options.workspace.trim() === '') throw new Error('长任务的 workspace 不能为空');
    if (options.target.trim() === '') throw new Error('长任务的 target 不能为空');
    const existing = this.liveFor(options.workspace, options.target);
    if (existing !== undefined) return this.snapshotOf(existing);
    const specs = resolveSpecs(this.definition, options.payload);
    const state =
      this.definition.context === undefined
        ? (undefined as unknown as S)
        : this.definition.context(options.payload);
    const startedAt = this.now();
    const controller = new AbortController();
    const run: TreeRun<S> = {
      id: this.nextId(),
      key: this.key,
      workspace: options.workspace,
      target: options.target,
      ...(options.headline === undefined ? {} : { headline: options.headline }),
      ...(options.session === undefined ? {} : { session: options.session }),
      payload: options.payload,
      state,
      stages: specs.map((spec) => ({
        id: spec.id,
        title: spec.title,
        own: 'pending',
        attempt: 1,
        events: [],
        artifacts: [],
        links: [],
        children: [],
      })),
      specs: new Map(specs.map((spec) => [spec.id, spec])),
      results: {},
      controller,
      status: 'running',
      startedAt,
      at: startedAt,
      seen: false,
      stopping: false,
      settled: false,
      waitStats: emptyWaitStats(),
    };
    this.runs.set(run.id, run);
    this.refresh(run);
    this.notify(run, 'start');
    void this.execute(run);
    return this.snapshotOf(run);
  }

  private async execute(run: TreeRun<S>): Promise<void> {
    for (const node of run.stages) {
      if (run.stopping) break;
      const before: LongTaskStageState = node.own;
      if (before !== 'pending') continue;
      await this.executeStage(run, node);
      if (run.stopping) break;
      const after: LongTaskStageState = node.own;
      if (after === 'failed' || after === 'stopped') break;
    }
    this.settle(run);
  }

  private async executeStage(run: TreeRun<S>, node: TreeNode): Promise<void> {
    const spec = run.specs.get(node.id);
    if (spec === undefined) {
      this.failNode(run, node, '定义里没有这一步');
      return;
    }
    node.own = 'running';
    node.startedAt = this.now();
        this.changed(run, node);
    const own = (): LongTaskStageState => node.own;
    const attempts = spec.attempts ?? 1;
    for (let attempt = 1; ; attempt += 1) {
      node.attempt = attempt;
      const made = this.makeContext(run, node);
      const started = ((): Promise<unknown> => {
        try {
          return spec.run(made.ctx);
        } catch (error) {
          return Promise.reject(error);
        }
      })();
      const outcome = await started.then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
      );
      made.close();
      if (outcome.ok) {
        if (this.stoppedOrSettled(run, node, own())) break;
        if (this.hasOpenChild(node)) {
          this.failNode(run, node, '子阶段还没结束，执行体就返回了');
          break;
        }
        if (outcome.value !== undefined) run.results[node.id] = outcome.value;
        node.own = 'done';
        node.endedAt = this.now();
        this.clearWaits([node]);
        node.intervention = undefined;
        node.handlers = undefined;
        this.changed(run, node);
        break;
      }
      if (this.stoppedOrSettled(run, node, own())) break;
      if (attempt < attempts) {
        this.clearWait(node);
        this.resetForRetry(node);
        node.events.push({
          at: this.now(),
          kind: 'warning',
          text: '第 ' + String(attempt) + ' 次失败：' + messageOf(outcome.error),
        });
        this.changed(run, node);
        continue;
      }
      this.failNode(run, node, messageOf(outcome.error));
      break;
    }
  }

  private stoppedOrSettled(run: TreeRun<S>, node: TreeNode, own: LongTaskStageState): boolean {
    if (run.stopping) {
      this.stopNode(run, node);
      return true;
    }
    if (own === 'skipped' || own === 'stopped') {
      this.changed(run, node);
      return true;
    }
    return false;
  }

  private waitingNode(id: string, stageId: string): TreeNode | null {
    const run = this.runs.get(id);
    if (run === undefined || run.settled || run.stopping) return null;
    const node = findNode(run.stages, stageId);
    return node !== undefined && node.own === 'waiting' ? node : null;
  }

  private openNode(
    id: string,
    stageId: string,
  ): { readonly run: TreeRun<S>; readonly node: TreeNode } | null {
    const run = this.runs.get(id);
    if (run === undefined || run.settled || run.stopping) return null;
    const node = findNode(run.stages, stageId);
    return node === undefined ? null : { run, node };
  }

  protected failNode(run: TreeRun<S>, node: TreeNode, why: string): void {
    this.clearWaits([node]);
    node.own = 'failed';
    node.why = why;
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
        this.changed(run, node);
  }

  private stopNode(run: TreeRun<S>, node: TreeNode): void {
    this.clearWaits([node]);
    node.own = 'stopped';
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
        this.changed(run, node);
  }

  stop(id: string, by?: string): boolean {
    if (!this.stoppable) return false;
    const run = this.runs.get(id);
    if (run === undefined || run.settled || run.stopping) return false;
    run.stopping = true;
    run.status = 'stopping';
    run.controller.abort();
    this.clearWaits(run.stages);
    this.touch(run);
    this.notify(run, 'stop', undefined, by);
    return true;
  }

  snapshot(id: string): LongTaskSnapshot | null {
    const run = this.runs.get(id);
    return run === undefined ? null : this.snapshotOf(run);
  }

  current(workspace: string): readonly LongTaskSnapshot[] {
    const nowMs = epochOf(this.now());
    const byTarget = new Map<string, TreeRun<S>>();
    for (const run of this.runs.values()) {
      if (run.workspace !== workspace) continue;
      if (!this.isLive(run) && !this.isRecent(run, nowMs)) continue;
      const existing = byTarget.get(run.target);
      if (existing === undefined || epochOf(run.startedAt) > epochOf(existing.startedAt)) {
        byTarget.set(run.target, run);
      }
    }
    return [...byTarget.values()].map((run) => this.snapshotOf(run));
  }

  live(): readonly LongTaskSnapshot[] {
    return [...this.runs.values()].filter((run) => !run.settled).map((run) => this.snapshotOf(run));
  }

  recent(): readonly LongTaskSnapshot[] {
    const nowMs = epochOf(this.now());
    return [...this.runs.values()]
      .filter((run) => !run.settled || this.isRecent(run, nowMs))
      .map((run) => this.snapshotOf(run));
  }

  seen(id: string): boolean {
    const run = this.runs.get(id);
    if (run === undefined || !run.settled) return false;
    run.seen = true;
    this.notify(run, 'seen');
    return true;
  }

  recheck(id: string, stageId: string): boolean {
    const node = this.waitingNode(id, stageId);
    if (node === null) return false;
    const handler = node.handlers?.recheck;
    if (handler === undefined) return false;
    handler();
    return true;
  }

  probe(id: string, stageId: string): HumanWaitProbeResult | Promise<HumanWaitProbeResult> | null {
    const found = this.openNode(id, stageId);
    if (found === null) return null;
    return this.probeWait(found.run, found.node);
  }

  confirm(id: string, stageId: string): boolean {
    const found = this.openNode(id, stageId);
    if (found === null || !this.activeWait(found.node)) return false;
    const runtime = found.node.waitRuntime;
    if (runtime === undefined) return false;
    this.finishWait(found.run, found.node, runtime.deferred.generation, { resumed: 'user' });
    return true;
  }

  answer(id: string, stageId: string, values: Readonly<Record<string, string>>): boolean {
    const node = this.waitingNode(id, stageId);
    if (node === null) return false;
    const handler = node.handlers?.answer;
    if (handler === undefined) return false;
    handler(values);
    return true;
  }

  onChange(listener: (change: LongTaskTreeChange) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private liveFor(workspace: string, target: string): TreeRun<S> | undefined {
    for (const run of this.runs.values()) {
      if (!run.settled && run.workspace === workspace && run.target === target) return run;
    }
    return undefined;
  }

  private isLive(run: TreeRun<S>): boolean {
    return !run.settled;
  }

  private isRecent(run: TreeRun<S>, nowMs: number): boolean {
    return run.settledAt !== undefined && nowMs - run.settledAt <= this.recentMs;
  }


}

export function createLongTaskTreeRegistry<S>(
  definition: LongTaskTreeDefinition<S>,
  options: LongTaskTreeOptions = {},
): LongTaskTreeRegistry<S> {
  return new TreeEngine(definition, options);
}
