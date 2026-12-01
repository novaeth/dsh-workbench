import { randomUUID } from 'node:crypto';
import type {
  LongTaskArtifact,
  LongTaskIntervention,
  LongTaskLink,
  LongTaskProgress,
} from '../../contract/long-task.js';
import type {
  LongTaskChildStage,
  LongTaskNeedHandlers,
  LongTaskRootScope,
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageContext,
  LongTaskStageEvent,
  LongTaskStageSpec,
  LongTaskStageState,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
  LongTaskTreeStart,
  LongTaskTreeStatus,
} from '../../contract/long-task-tree.js';
import { epochOf, nowIso } from '../runtime/time.js';

export const LONG_TASK_STAGE_TITLE_MAX = 40;
export const LONG_TASK_STAGE_ATTEMPTS_MAX = 10;
export const LONG_TASK_TREE_RECENT_MS = 10 * 60 * 1000;

export interface LongTaskTreeOptions {
  readonly now?: (() => string) | undefined;
  readonly nextId?: (() => string) | undefined;
  readonly recentMs?: number | undefined;
}

interface TreeNode {
  readonly id: string;
  readonly title: string;
  own: LongTaskStageState;
  attempt: number;
  events: LongTaskStageEvent[];
  artifacts: LongTaskArtifact[];
  links: LongTaskLink[];
  intervention?: LongTaskIntervention | undefined;
  handlers?: LongTaskNeedHandlers | undefined;
  why?: string | undefined;
  startedAt?: string | undefined;
  endedAt?: string | undefined;
  readonly children: TreeNode[];
}

interface TreeRun<S> {
  readonly id: string;
  readonly key: string;
  readonly workspace: string;
  readonly target: string;
  readonly headline?: string | undefined;
  readonly session?: string | undefined;
  readonly payload: unknown;
  readonly state: S;
  readonly stages: TreeNode[];
  readonly specs: ReadonlyMap<string, LongTaskStageSpec<S>>;
  readonly results: Record<string, unknown>;
  readonly root: {
    events: LongTaskStageEvent[];
    artifacts: LongTaskArtifact[];
    links: LongTaskLink[];
  };
  readonly controller: AbortController;
  status: LongTaskTreeStatus;
  startedAt: string;
  at: string;
  settledAt?: number | undefined;
  seen: boolean;
  stopping: boolean;
  settled: boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertTitle(title: string, where: string): void {
  const trimmed = title.trim();
  if (trimmed === '') throw new Error(where + ' 的 title 不能为空');
  if (trimmed.length > LONG_TASK_STAGE_TITLE_MAX) {
    throw new Error(where + ' 的 title 超过 ' + String(LONG_TASK_STAGE_TITLE_MAX) + ' 字');
  }
}

function assertLocalId(id: string, where: string): void {
  if (id.trim() === '') throw new Error(where + ' 的 id 不能为空');
  if (id.includes('.')) throw new Error(where + ' 的 id 不能含 .（它是树路径分隔符）');
}

function validateSpecs<S>(specs: readonly LongTaskStageSpec<S>[]): void {
  if (specs.length === 0) throw new Error('长任务的 stages 至少要有一步');
  const seen = new Set<string>();
  for (const spec of specs) {
    assertLocalId(spec.id, 'stage ' + JSON.stringify(spec.id));
    if (seen.has(spec.id)) throw new Error('stage id 重复：' + spec.id);
    seen.add(spec.id);
    assertTitle(spec.title, 'stage ' + spec.id);
    if (typeof spec.run !== 'function') throw new Error('stage ' + spec.id + ' 缺少 run');
    const attempts = spec.attempts ?? 1;
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > LONG_TASK_STAGE_ATTEMPTS_MAX) {
      throw new Error('stage ' + spec.id + ' 的 attempts 必须在 1..' + String(LONG_TASK_STAGE_ATTEMPTS_MAX));
    }
  }
}

function validateDefinition<S>(definition: LongTaskTreeDefinition<S>): void {
  if (definition.key.trim() === '') throw new Error('长任务的 key 不能为空');
  if (definition.stoppable !== true && definition.stoppable !== false) {
    throw new Error('长任务必须显式声明 stoppable');
  }
  if (Array.isArray(definition.stages)) validateSpecs(definition.stages);
  else if (typeof definition.stages !== 'function') throw new Error('长任务的 stages 必须是数组或函数');
  if (definition.context !== undefined && typeof definition.context !== 'function') {
    throw new Error('长任务的 context 必须是函数');
  }
}

function resolveSpecs<S>(
  definition: LongTaskTreeDefinition<S>,
  payload: unknown,
): readonly LongTaskStageSpec<S>[] {
  const specs = typeof definition.stages === 'function' ? definition.stages(payload) : definition.stages;
  validateSpecs(specs);
  return specs;
}

class TreeEngine<S> implements LongTaskTreeRegistry<S> {
  key: string;
  stoppable: boolean;
  private definition: LongTaskTreeDefinition<S>;
  private readonly now: () => string;
  private readonly nextId: () => string;
  private readonly recentMs: number;
  private readonly runs = new Map<string, TreeRun<S>>();
  private readonly listeners = new Set<(change: LongTaskTreeChange) => void>();

  constructor(definition: LongTaskTreeDefinition<S>, options: LongTaskTreeOptions = {}) {
    validateDefinition(definition);
    this.definition = definition;
    this.key = definition.key;
    this.stoppable = definition.stoppable;
    this.now = options.now ?? nowIso;
    this.nextId = options.nextId ?? randomUUID;
    this.recentMs = options.recentMs ?? LONG_TASK_TREE_RECENT_MS;
  }

  rebind(definition: LongTaskTreeDefinition<S>): void {
    validateDefinition(definition);
    this.definition = definition;
    this.key = definition.key;
    this.stoppable = definition.stoppable;
  }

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
      root: { events: [], artifacts: [], links: [] },
      controller,
      status: 'running',
      startedAt,
      at: startedAt,
      seen: false,
      stopping: false,
      settled: false,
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
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
    const own = (): LongTaskStageState => node.own;
    const attempts = spec.attempts ?? 1;
    for (let attempt = 1; ; attempt += 1) {
      node.attempt = attempt;
      const made = this.makeContext(run, node);
      try {
        const value = await spec.run(made.ctx);
        made.close();
        if (run.stopping) {
          this.stopNode(run, node);
          return;
        }
        if (own() === 'skipped' || own() === 'stopped') {
          this.touch(run);
          this.refresh(run);
          this.notify(run, 'stage', node.id);
          return;
        }
        if (this.hasOpenChild(node)) {
          this.failNode(run, node, '子阶段还没收尾，执行体就返回了');
          return;
        }
        if (value !== undefined) run.results[node.id] = value;
        node.own = 'done';
        node.endedAt = this.now();
        node.intervention = undefined;
        node.handlers = undefined;
        this.touch(run);
        this.refresh(run);
        this.notify(run, 'stage', node.id);
        return;
      } catch (error) {
        made.close();
        if (run.stopping) {
          this.stopNode(run, node);
          return;
        }
        if (own() === 'skipped' || own() === 'stopped') {
          this.touch(run);
          this.refresh(run);
          this.notify(run, 'stage', node.id);
          return;
        }
        if (attempt < attempts) {
          node.children.length = 0;
          node.artifacts.length = 0;
          node.links.length = 0;
          node.intervention = undefined;
          node.handlers = undefined;
          node.own = 'running';
          node.events.push({
            at: this.now(),
            kind: 'warning',
            text: '第 ' + String(attempt) + ' 次失败：' + messageOf(error),
          });
          this.touch(run);
          this.refresh(run);
          this.notify(run, 'stage', node.id);
          continue;
        }
        this.failNode(run, node, messageOf(error));
        return;
      }
    }
  }

  private failNode(run: TreeRun<S>, node: TreeNode, why: string): void {
    node.own = 'failed';
    node.why = why;
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
  }

  private stopNode(run: TreeRun<S>, node: TreeNode): void {
    node.own = 'stopped';
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
  }

  private makeContext(
    run: TreeRun<S>,
    node: TreeNode,
  ): { ctx: LongTaskStageContext<S>; close: () => void } {
    let closed = false;
    const guard = (): void => {
      if (closed) throw new Error('阶段已经结束，不能再写');
      if (isTerminal(node.own)) throw new Error('阶段已经收尾，不能再写');
    };
    const ctx: LongTaskStageContext<S> = {
      id: node.id,
      title: node.title,
      workspace: run.workspace,
      runId: run.id,
      ...(run.session === undefined ? {} : { session: run.session }),
      payload: run.payload,
      signal: run.controller.signal,
      attempt: node.attempt,
      state: run.state,
      results: run.results,
      root: this.rootScope(run),
      log: (text, links) => {
        guard();
        this.event(run, node, 'log', text, links);
      },
      warn: (text, links) => {
        guard();
        this.event(run, node, 'warning', text, links);
      },
      artifact: (item) => {
        guard();
        node.artifacts.push(item);
        this.touch(run);
        this.refresh(run);
        this.notify(run, 'stage', node.id);
      },
      link: (item) => {
        guard();
        node.links.push(item);
        this.touch(run);
        this.refresh(run);
        this.notify(run, 'stage', node.id);
      },
      need: (intervention, handlers) => {
        guard();
        this.needNode(run, node, intervention, handlers);
      },
      skip: (reason) => {
        guard();
        this.skipNode(run, node, reason);
      },
      child: (id, title) => {
        guard();
        return this.addChild(run, node, id, title);
      },
    };
    return {
      ctx,
      close: () => {
        closed = true;
      },
    };
  }

  private event(
    run: TreeRun<S>,
    node: TreeNode,
    kind: LongTaskStageEvent['kind'],
    text: string,
    links?: readonly LongTaskLink[],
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
    if (node.own === 'pending' || node.own === 'waiting') node.own = 'running';
    if (node.own === 'running') {
      node.intervention = undefined;
      node.handlers = undefined;
    }
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
  }

  private needNode(
    run: TreeRun<S>,
    node: TreeNode,
    intervention: LongTaskIntervention,
    handlers?: LongTaskNeedHandlers,
  ): void {
    if (isTerminal(node.own)) throw new Error('阶段已经收尾，不能再要人处理');
    const at = this.now();
    if (node.startedAt === undefined) node.startedAt = at;
    node.own = 'waiting';
    node.intervention = intervention;
    node.handlers = handlers;
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
  }

  private skipNode(run: TreeRun<S>, node: TreeNode, reason?: string): void {
    if (isTerminal(node.own)) throw new Error('阶段已经收尾，不能再跳过');
    if (this.hasFailedChild(node)) throw new Error('子阶段已经失败，不能把父阶段标成跳过');
    node.own = 'skipped';
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
    if (reason !== undefined && reason.trim() !== '') {
      node.events.push({ at: node.endedAt, kind: 'log', text: reason });
    }
    for (const child of node.children) this.markSkipped(child);
    this.touch(run);
    this.refresh(run);
    this.notify(run, 'stage', node.id);
  }

  private markSkipped(node: TreeNode): void {
    if (isTerminal(node.own)) return;
    node.own = 'skipped';
    node.endedAt = this.now();
    node.intervention = undefined;
    node.handlers = undefined;
    for (const child of node.children) this.markSkipped(child);
  }

  private addChild(run: TreeRun<S>, parent: TreeNode, id: string, title: string): LongTaskChildStage {
    if (isTerminal(parent.own)) throw new Error('父阶段已经收尾，不能再挂子阶段');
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

  private childHandle(run: TreeRun<S>, node: TreeNode): LongTaskChildStage {
    const guard = (): void => {
      if (isTerminal(node.own)) throw new Error('子阶段已经收尾，不能再写');
    };
    return {
      id: node.id,
      title: node.title,
      workspace: run.workspace,
      runId: run.id,
      ...(run.session === undefined ? {} : { session: run.session }),
      signal: run.controller.signal,
      enter: () => {
        guard();
        if (node.own === 'pending' || node.own === 'waiting') {
          node.own = 'running';
          node.intervention = undefined;
          node.handlers = undefined;
          if (node.startedAt === undefined) node.startedAt = this.now();
          this.touch(run);
          this.refresh(run);
          this.notify(run, 'stage', node.id);
        }
      },
      log: (text, links) => {
        guard();
        this.event(run, node, 'log', text, links);
      },
      warn: (text, links) => {
        guard();
        this.event(run, node, 'warning', text, links);
      },
      artifact: (item) => {
        guard();
        node.artifacts.push(item);
        this.touch(run);
        this.refresh(run);
        this.notify(run, 'stage', node.id);
      },
      link: (item) => {
        guard();
        node.links.push(item);
        this.touch(run);
        this.refresh(run);
        this.notify(run, 'stage', node.id);
      },
      need: (intervention, handlers) => {
        guard();
        this.needNode(run, node, intervention, handlers);
      },
      done: (output) => {
        guard();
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
        this.touch(run);
        this.refresh(run);
        this.notify(run, 'stage', node.id);
      },
      fail: (why) => {
        guard();
        this.failNode(run, node, why);
      },
      skip: (reason) => {
        guard();
        this.skipNode(run, node, reason);
      },
      retry: () => {
        if (node.own === 'stopped') throw new Error('已经停下的阶段不能重试');
        node.children.length = 0;
        node.artifacts.length = 0;
        node.links.length = 0;
        node.intervention = undefined;
        node.handlers = undefined;
        node.attempt += 1;
        node.own = 'running';
        node.events.push({
          at: this.now(),
          kind: 'warning',
          text: '第 ' + String(node.attempt) + ' 次',
        });
        this.touch(run);
        this.refresh(run);
        this.notify(run, 'stage', node.id);
      },
      child: (id, title) => {
        guard();
        return this.addChild(run, node, id, title);
      },
    };
  }

  private rootScope(run: TreeRun<S>): LongTaskRootScope {
    const event = (kind: LongTaskStageEvent['kind'], text: string, links?: readonly LongTaskLink[]): void => {
      run.root.events.push({
        at: this.now(),
        kind,
        text,
        ...(links === undefined || links.length === 0 ? {} : { links }),
      });
      this.touch(run);
      this.notify(run, 'root');
    };
    return {
      log: (text, links) => {
        event('log', text, links);
      },
      warn: (text, links) => {
        event('warning', text, links);
      },
      artifact: (item) => {
        run.root.artifacts.push(item);
        this.touch(run);
        this.notify(run, 'root');
      },
      link: (item) => {
        run.root.links.push(item);
        this.touch(run);
        this.notify(run, 'root');
      },
    };
  }

  private stageOf(node: TreeNode): LongTaskStage {
    const handlers = node.handlers;
    return {
      id: node.id,
      title: node.title,
      state: this.derive(node),
      attempt: node.attempt,
      progress: this.progressOf(node),
      ...(node.startedAt === undefined ? {} : { startedAt: node.startedAt }),
      ...(node.endedAt === undefined ? {} : { endedAt: node.endedAt }),
      events: node.events.map((event) => ({ ...event })),
      artifacts: [...node.artifacts],
      links: [...node.links],
      ...(node.intervention === undefined ? {} : { intervention: node.intervention }),
      ...(handlers?.recheck === undefined ? {} : { resumable: true }),
      ...(handlers?.answer === undefined ? {} : { answerable: true }),
      ...(node.why === undefined ? {} : { why: node.why }),
      children: node.children.map((child) => this.stageOf(child)),
    };
  }

  private derive(node: TreeNode): LongTaskStageState {
    if (node.own === 'failed' || node.own === 'stopped' || node.own === 'skipped') return node.own;
    const states = node.children.map((child) => this.derive(child));
    if (states.includes('failed')) return 'failed';
    if (states.includes('stopped')) return 'stopped';
    if (node.own === 'waiting' || states.includes('waiting')) return 'waiting';
    if (node.own === 'running' || states.includes('running')) return 'running';
    if (node.own === 'pending' && node.children.length === 0) return 'pending';
    if (node.own === 'pending') return 'pending';
    return 'done';
  }

  private progressOf(node: TreeNode): LongTaskProgress {
    if (node.children.length === 0) {
      const state = this.derive(node);
      return { done: state === 'done' || state === 'skipped' ? 1 : 0, total: 1 };
    }
    let done = 0;
    let total = 0;
    for (const child of node.children) {
      const one = this.progressOf(child);
      done += one.done;
      total += one.total;
    }
    return { done, total };
  }

  private refresh(run: TreeRun<S>): void {
    if (run.settled) return;
    run.status = this.statusOf(run);
  }

  private statusOf(run: TreeRun<S>): LongTaskTreeStatus {
    if (run.stopping) return 'stopping';
    const states = run.stages.map((node) => this.derive(node));
    if (states.includes('waiting')) return 'needs-human';
    if (states.includes('failed')) return 'failed';
    if (states.includes('running')) return 'running';
    if (states.includes('stopped')) return 'stopped';
    if (states.every((state) => state === 'done' || state === 'skipped')) return 'ok';
    return 'running';
  }

  private hasOpenChild(node: TreeNode): boolean {
    for (const child of node.children) {
      const state = this.derive(child);
      if (state === 'pending' || state === 'running' || state === 'waiting') return true;
      if (this.hasOpenChild(child)) return true;
    }
    return false;
  }

  private hasFailedChild(node: TreeNode): boolean {
    for (const child of node.children) {
      if (this.derive(child) === 'failed') return true;
      if (this.hasFailedChild(child)) return true;
    }
    return false;
  }

  private touch(run: TreeRun<S>): void {
    run.at = this.now();
  }

  private notify(run: TreeRun<S>, kind: LongTaskTreeChange['kind'], stageId?: string, by?: string): void {
    const change: LongTaskTreeChange = {
      kind,
      snapshot: this.snapshotOf(run),
      ...(stageId === undefined ? {} : { stageId }),
      ...(by === undefined ? {} : { by }),
    };
    for (const listener of this.listeners) listener(change);
  }

  private settle(run: TreeRun<S>): void {
    if (run.settled) return;
    run.settled = true;
    if (run.stopping) {
      this.stopActive(run.stages);
      run.status = 'stopped';
    } else {
      run.status = this.statusOf(run);
    }
    run.settledAt = epochOf(this.now());
    this.touch(run);
    this.notify(run, 'settle');
  }

  private stopActive(nodes: readonly TreeNode[]): void {
    for (const node of nodes) {
      const state = this.derive(node);
      if (state === 'running' || state === 'waiting') {
        node.own = 'stopped';
        node.endedAt = this.now();
        node.intervention = undefined;
        node.handlers = undefined;
      }
      this.stopActive(node.children);
    }
  }

  stop(id: string, by?: string): boolean {
    if (!this.stoppable) return false;
    const run = this.runs.get(id);
    if (run === undefined || run.settled || run.stopping) return false;
    run.stopping = true;
    run.status = 'stopping';
    run.controller.abort();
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
    const run = this.runs.get(id);
    if (run === undefined || run.settled) return false;
    const node = findNode(run.stages, stageId);
    if (node === undefined || node.own !== 'waiting') return false;
    const handler = node.handlers?.recheck;
    if (handler === undefined) return false;
    handler();
    return true;
  }

  answer(id: string, stageId: string, values: Readonly<Record<string, string>>): boolean {
    const run = this.runs.get(id);
    if (run === undefined || run.settled) return false;
    const node = findNode(run.stages, stageId);
    if (node === undefined || node.own !== 'waiting') return false;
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

  private snapshotOf(run: TreeRun<S>): LongTaskSnapshot {
    let done = 0;
    let total = 0;
    for (const node of run.stages) {
      const one = this.progressOf(node);
      done += one.done;
      total += one.total;
    }
    return {
      id: run.id,
      key: run.key,
      workspace: run.workspace,
      target: run.target,
      ...(run.headline === undefined ? {} : { headline: run.headline }),
      status: run.status,
      progress: { done, total },
      stages: run.stages.map((node) => this.stageOf(node)),
      root: {
        events: run.root.events.map((event) => ({ ...event })),
        artifacts: [...run.root.artifacts],
        links: [...run.root.links],
      },
      startedAt: run.startedAt,
      at: run.at,
      ...(run.session === undefined ? {} : { session: run.session }),
      seen: run.seen,
    };
  }
}

function isTerminal(state: LongTaskStageState): boolean {
  return state === 'done' || state === 'failed' || state === 'skipped' || state === 'stopped';
}

function findNode(nodes: readonly TreeNode[], id: string): TreeNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNode(node.children, id);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function createLongTaskTreeRegistry<S>(
  definition: LongTaskTreeDefinition<S>,
  options: LongTaskTreeOptions = {},
): LongTaskTreeRegistry<S> {
  return new TreeEngine(definition, options);
}
