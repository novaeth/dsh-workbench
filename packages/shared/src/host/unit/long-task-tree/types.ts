import type {
  PresentationArtifact as LongTaskArtifact,
  PresentationIntervention as LongTaskIntervention,
  PresentationLink as LongTaskLink,
} from '../../../contract/long-task/presentation.js';
import type {
  LongTaskNeedHandlers,
  LongTaskStageEvent,
  LongTaskStageSpec,
  LongTaskStageState,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeStatus,
} from '../../../contract/long-task/tree.js';
import type { HumanWaitOptions, HumanWaitPort, HumanWaitResult } from '../../../contract/long-task/wait.js';

export const LONG_TASK_STAGE_TITLE_MAX = 40;
export const LONG_TASK_STAGE_ATTEMPTS_MAX = 10;
export const LONG_TASK_TREE_RECENT_MS = 10 * 60 * 1000;

export interface LongTaskTreeOptions {
  readonly now?: (() => string) | undefined;
  readonly clock?: (() => number) | undefined;
  readonly sleep?: ((ms: number, signal: AbortSignal) => Promise<void>) | undefined;
  readonly nextId?: (() => string) | undefined;
  readonly recentMs?: number | undefined;
}

export interface TreeNode {
  readonly id: string;
  readonly title: string;
  own: LongTaskStageState;
  attempt: number;
  events: LongTaskStageEvent[];
  artifacts: LongTaskArtifact[];
  links: LongTaskLink[];
  intervention?: LongTaskIntervention | undefined;
  handlers?: LongTaskNeedHandlers | undefined;
  wait?: WaitState | undefined;
  waitSeq?: number | undefined;
  waitRuntime?: WaitRuntime | undefined;
  why?: string | undefined;
  startedAt?: string | undefined;
  endedAt?: string | undefined;
  readonly children: TreeNode[];
}

export interface WaitState {
  mode: 'auto' | 'manual';
  timedOut: boolean;
  checking: boolean;
  checks: number;
  since: string;
  idleSince: string;
  degradeReason?: 'errors' | 'deadline' | 'idle' | undefined;
  lastCheckAt?: string | undefined;
  lastCheckResult?: 'ok' | 'no' | 'error' | undefined;
  timeoutMs: number;
}

export interface WaitInflight {
  readonly controller: AbortController;
  readonly generation: number;
}

export interface WaitResolvedOptions {
  readonly check: HumanWaitOptions['check'];
  readonly everyMs: number | ((n: number) => number);
  readonly checkTimeoutMs: number;
  readonly maxMs: number;
  readonly onTimeout: 'manual' | 'return' | 'fail';
  readonly errorsBeforeManual: number;
  readonly idleStopMs: number;
  readonly answer: HumanWaitOptions['answer'];
}

export interface WaitDeferred {
  readonly resolve: (result: HumanWaitResult) => void;
  readonly reject: (error: unknown) => void;
  readonly generation: number;
}

export interface WaitRuntime {
  readonly port: HumanWaitPort;
  readonly options: WaitResolvedOptions;
  readonly deferred: WaitDeferred;
  errors: number;
  serial: number;
  loop?: AbortController | undefined;
  inflight?: WaitInflight | undefined;
}

export interface TreeWaitStats {
  autoEntries: number;
  probes: number;
  rechecks: number;
  probeResumes: number;
  userResumes: number;
  answerResumes: number;
  errorDegrades: number;
  deadlineDegrades: number;
  idleDegrades: number;
}

export function emptyWaitStats(): TreeWaitStats {
  return {
    autoEntries: 0,
    probes: 0,
    rechecks: 0,
    probeResumes: 0,
    userResumes: 0,
    answerResumes: 0,
    errorDegrades: 0,
    deadlineDegrades: 0,
    idleDegrades: 0,
  };
}

export interface TreeRun<S> {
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
  readonly controller: AbortController;
  status: LongTaskTreeStatus;
  startedAt: string;
  at: string;
  settledAt?: number | undefined;
  seen: boolean;
  stopping: boolean;
  settled: boolean;
  readonly waitStats: TreeWaitStats;
}

export interface TreeHost<S> {
  readonly now: () => string;
  readonly clock: () => number;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  changed(run: TreeRun<S>, node: TreeNode): void;
  notify(run: TreeRun<S>, kind: LongTaskTreeChange['kind'], stageId?: string, by?: string): void;
}

export function abortError(): Error {
  const error = new Error('等待已结束');
  error.name = 'AbortError';
  return error;
}

export function sleepMs(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError());
  const cancel = new AbortController();
  const wake = new Promise<void>((resolve) => {
    const handle = setTimeout(() => {
      cancel.abort();
      resolve();
    }, Math.max(0, ms));
    cancel.signal.addEventListener('abort', () => clearTimeout(handle), { once: true });
  });
  const stop = new Promise<never>((_, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        cancel.abort();
        reject(abortError());
      },
      { once: true },
    );
  });
  return Promise.race([wake, stop]);
}

export function assertTitle(title: string, where: string): void {
  const trimmed = title.trim();
  if (trimmed === '') throw new Error(where + ' 的 title 不能为空');
  if (trimmed.length > LONG_TASK_STAGE_TITLE_MAX) {
    throw new Error(where + ' 的 title 超过 ' + String(LONG_TASK_STAGE_TITLE_MAX) + ' 字');
  }
}

export function assertLocalId(id: string, where: string): void {
  if (id.trim() === '') throw new Error(where + ' 的 id 不能为空');
  if (id.includes('.')) throw new Error(where + ' 的 id 不能含 .（它是树路径分隔符）');
}

export function validateSpecs<S>(specs: readonly LongTaskStageSpec<S>[]): void {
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

export function validateDefinition<S>(definition: LongTaskTreeDefinition<S>): void {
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

export function resolveSpecs<S>(
  definition: LongTaskTreeDefinition<S>,
  payload: unknown,
): readonly LongTaskStageSpec<S>[] {
  const specs = typeof definition.stages === 'function' ? definition.stages(payload) : definition.stages;
  validateSpecs(specs);
  return specs;
}

export function isTerminal(state: LongTaskStageState): boolean {
  return state === 'done' || state === 'failed' || state === 'skipped' || state === 'stopped';
}

export function findNode(nodes: readonly TreeNode[], id: string): TreeNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNode(node.children, id);
    if (found !== undefined) return found;
  }
  return undefined;
}
