import { randomUUID } from 'node:crypto';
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
import { epochOf, now as nowMs, nowIso } from '../../runtime/time.js';
import { hasOpenChild, snapshotOf, statusOf } from './derive.js';
import { failNode, makeContext, resetForRetry, settle, stopNode } from './stages.js';
import { activeWait, clearWait, clearWaits, finishWait, probeWait } from './waiting.js';
import {
  emptyWaitStats,
  findNode,
  resolveSpecs,
  sleepMs,
  validateDefinition,
  LONG_TASK_TREE_RECENT_MS,
  type LongTaskTreeOptions,
  type TreeHost,
  type TreeNode,
  type TreeRun,
} from './types.js';

export class TreeEngine<S> implements LongTaskTreeRegistry<S> {
  key: string;
  stoppable: boolean;
  private definition: LongTaskTreeDefinition<S>;
  private readonly nowFn: () => string;
  private readonly clockFn: () => number;
  private readonly sleepFn: (ms: number, signal: AbortSignal) => Promise<void>;
  private readonly nextId: () => string;
  private readonly recentMs: number;
  private readonly runs = new Map<string, TreeRun<S>>();
  private readonly listeners = new Set<(change: LongTaskTreeChange) => void>();
  private readonly host: TreeHost<S>;

  constructor(definition: LongTaskTreeDefinition<S>, options: LongTaskTreeOptions = {}) {
    validateDefinition(definition);
    this.definition = definition;
    this.key = definition.key;
    this.stoppable = definition.stoppable;
    const clock = options.clock;
    const now = options.now;
    if (clock !== undefined) {
      this.clockFn = clock;
      this.nowFn = () => new Date(clock()).toISOString();
    } else if (now !== undefined) {
      this.nowFn = now;
      this.clockFn = () => epochOf(now());
    } else {
      this.clockFn = nowMs;
      this.nowFn = nowIso;
    }
    this.sleepFn = options.sleep ?? sleepMs;
    this.nextId = options.nextId ?? randomUUID;
    this.recentMs = options.recentMs ?? LONG_TASK_TREE_RECENT_MS;
    this.host = {
      now: () => this.nowFn(),
      clock: () => this.clockFn(),
      sleep: (ms, signal) => this.sleepFn(ms, signal),
      changed: (run, node) => this.changed(run, node),
      notify: (run, kind, stageId, by) => this.notify(run, kind, stageId, by),
    };
  }

  rebind(definition: LongTaskTreeDefinition<S>): void {
    validateDefinition(definition);
    this.definition = definition;
    this.key = definition.key;
    this.stoppable = definition.stoppable;
  }

  private touch(run: TreeRun<S>): void {
    run.at = this.nowFn();
  }

  private changed(run: TreeRun<S>, node: TreeNode): void {
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
  }

  private refresh(run: TreeRun<S>): void {
    if (run.settled) return;
    run.status = statusOf(run);
  }

  private notify(run: TreeRun<S>, kind: LongTaskTreeChange['kind'], stageId?: string, by?: string): void {
    const change: LongTaskTreeChange = {
      kind,
      snapshot: snapshotOf(run),
      ...(stageId === undefined ? {} : { stageId }),
      ...(by === undefined ? {} : { by }),
    };
    for (const listener of this.listeners) listener(change);
  }

  start(options: LongTaskTreeStart): LongTaskSnapshot {
    if (options.workspace.trim() === '') throw new Error('长任务的 workspace 不能为空');
    if (options.target.trim() === '') throw new Error('长任务的 target 不能为空');
    const existing = this.liveFor(options.workspace, options.target);
    if (existing !== undefined) return snapshotOf(existing);
    const specs = resolveSpecs(this.definition, options.payload);
    const state =
      this.definition.context === undefined ? (undefined as unknown as S) : this.definition.context(options.payload);
    const startedAt = this.nowFn();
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
    return snapshotOf(run);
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
    settle(this.host, run);
  }

  private async executeStage(run: TreeRun<S>, node: TreeNode): Promise<void> {
    const spec = run.specs.get(node.id);
    if (spec === undefined) {
      failNode(this.host, run, node, '定义里没有这一步');
      return;
    }
    node.own = 'running';
    node.startedAt = this.nowFn();
    this.changed(run, node);
    const own = (): LongTaskStageState => node.own;
    const attempts = spec.attempts ?? 1;
    for (let attempt = 1; ; attempt += 1) {
      node.attempt = attempt;
      const made = makeContext(this.host, run, node);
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
        if (hasOpenChild(node)) {
          failNode(this.host, run, node, '子阶段还没结束，执行体就返回了');
          break;
        }
        if (outcome.value !== undefined) run.results[node.id] = outcome.value;
        node.own = 'done';
        node.endedAt = this.nowFn();
        clearWaits([node]);
        node.intervention = undefined;
        node.handlers = undefined;
        this.changed(run, node);
        break;
      }
      if (this.stoppedOrSettled(run, node, own())) break;
      if (attempt < attempts) {
        clearWait(node);
        resetForRetry(node);
        node.events.push({
          at: this.nowFn(),
          kind: 'warning',
          text: '第 ' + String(attempt) + ' 次失败：' + messageOf(outcome.error),
        });
        this.changed(run, node);
        continue;
      }
      failNode(this.host, run, node, messageOf(outcome.error));
      break;
    }
  }

  private stoppedOrSettled(run: TreeRun<S>, node: TreeNode, own: LongTaskStageState): boolean {
    if (run.stopping) {
      stopNode(this.host, run, node);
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

  private openNode(id: string, stageId: string): { readonly run: TreeRun<S>; readonly node: TreeNode } | null {
    const run = this.runs.get(id);
    if (run === undefined || run.settled || run.stopping) return null;
    const node = findNode(run.stages, stageId);
    return node === undefined ? null : { run, node };
  }

  stop(id: string, by?: string): boolean {
    if (!this.stoppable) return false;
    const run = this.runs.get(id);
    if (run === undefined || run.settled || run.stopping) return false;
    run.stopping = true;
    run.status = 'stopping';
    run.controller.abort();
    clearWaits(run.stages);
    this.touch(run);
    this.notify(run, 'stop', undefined, by);
    return true;
  }

  snapshot(id: string): LongTaskSnapshot | null {
    const run = this.runs.get(id);
    return run === undefined ? null : snapshotOf(run);
  }

  current(workspace: string): readonly LongTaskSnapshot[] {
    const nowMs = epochOf(this.nowFn());
    const byTarget = new Map<string, TreeRun<S>>();
    for (const run of this.runs.values()) {
      if (run.workspace !== workspace) continue;
      if (!this.isLive(run) && !this.isRecent(run, nowMs)) continue;
      const existing = byTarget.get(run.target);
      if (existing === undefined || epochOf(run.startedAt) > epochOf(existing.startedAt)) {
        byTarget.set(run.target, run);
      }
    }
    return [...byTarget.values()].map((run) => snapshotOf(run));
  }

  live(): readonly LongTaskSnapshot[] {
    return [...this.runs.values()].filter((run) => !run.settled).map((run) => snapshotOf(run));
  }

  recent(): readonly LongTaskSnapshot[] {
    const nowMs = epochOf(this.nowFn());
    return [...this.runs.values()]
      .filter((run) => !run.settled || this.isRecent(run, nowMs))
      .map((run) => snapshotOf(run));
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
    return probeWait(this.host, found.run, found.node);
  }

  confirm(id: string, stageId: string): boolean {
    const found = this.openNode(id, stageId);
    if (found === null || !activeWait(found.node)) return false;
    const runtime = found.node.waitRuntime;
    if (runtime === undefined) return false;
    finishWait(this.host, found.run, found.node, runtime.deferred.generation, { resumed: 'user' });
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