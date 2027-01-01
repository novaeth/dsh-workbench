import type {
  PresentationArtifact as LongTaskArtifact,
  PresentationIntervention as LongTaskIntervention,
  PresentationLink as LongTaskLink,
} from './presentation.js';
import type { HumanWaitPort, HumanWaitProbeResult } from './wait.js';

/** 阶段状态：pending 还没跑；running 在跑；waiting 等人；done/failed/skipped/stopped 是终态。 */
export type LongTaskStageState =
  | 'pending'
  | 'running'
  | 'waiting'
  | 'done'
  | 'failed'
  | 'skipped'
  | 'stopped';

/** 整趟任务的状态；比阶段少两个终态，登录是等待阶段的动作，不是独立状态。 */
export type LongTaskTreeStatus =
  | 'running'
  | 'stopping'
  | 'needs-human'
  | 'stopped'
  | 'ok'
  | 'failed';

/** 阶段里的一条过程记录：日志或警告；没有自己的状态点。 */
export interface LongTaskStageEvent {
  readonly at: string;
  readonly kind: 'log' | 'warning';
  readonly text: string;
  readonly links?: readonly LongTaskLink[] | undefined;
}

/** 树里的一个阶段；children 空就是叶子。 */
export interface LongTaskStage {
  readonly id: string;
  readonly title: string;
  readonly state: LongTaskStageState;
  readonly attempt: number;
  readonly progress: LongTaskProgress;
  readonly startedAt?: string | undefined;
  readonly endedAt?: string | undefined;
  readonly events: readonly LongTaskStageEvent[];
  readonly artifacts: readonly LongTaskArtifact[];
  readonly links: readonly LongTaskLink[];
  readonly intervention?: LongTaskIntervention | undefined;
  readonly resumable?: boolean | undefined;
  readonly answerable?: boolean | undefined;
  readonly wait?: LongTaskStageWait | undefined;
  readonly waitSeq?: number | undefined;
  readonly why?: string | undefined;
  readonly children: readonly LongTaskStage[];
}

/** 一个阶段当前的等待：怎么等、查了几次、从哪一刻起算、为什么降级。 */
export interface LongTaskStageWait {
  readonly mode: 'auto' | 'manual';
  readonly timedOut: boolean;
  readonly checking: boolean;
  readonly checks: number;
  readonly since: string;
  readonly idleSince: string;
  readonly degradeReason?: 'errors' | 'deadline' | 'idle' | undefined;
  readonly lastCheckAt?: string | undefined;
  readonly lastCheckResult?: 'ok' | 'no' | 'error' | undefined;
  readonly timeoutMs: number;
}

/** 一趟里等待的累计计数：进过几次等待、探了几次、人工复查几次、谁恢复的、为什么降级。 */
export interface LongTaskWaitStats {
  readonly autoEntries: number;
  readonly probes: number;
  readonly rechecks: number;
  readonly probeResumes: number;
  readonly userResumes: number;
  readonly answerResumes: number;
  readonly errorDegrades: number;
  readonly deadlineDegrades: number;
  readonly idleDegrades: number;
}

/** 一趟长任务的快照：整棵树、派生状态与进度。 */
export interface LongTaskSnapshot {
  readonly id: string;
  readonly key: string;
  readonly workspace: string;
  readonly target: string;
  readonly headline?: string | undefined;
  readonly status: LongTaskTreeStatus;
  readonly progress: LongTaskProgress;
  readonly stages: readonly LongTaskStage[];
  readonly startedAt: string;
  readonly at: string;
  readonly session?: string | undefined;
  readonly seen: boolean;
  readonly waitStats?: LongTaskWaitStats | undefined;
}

/** 等待阶段上的两个可选动作：只请模块再看一眼 / 交回执。 */
export interface LongTaskNeedHandlers {
  readonly recheck?: (() => void) | undefined;
  readonly answer?: ((values: Readonly<Record<string, string>>) => void) | undefined;
  readonly confirm?: (() => void) | undefined;
}

/** 一个阶段挂上来的子阶段句柄；执行器（桥、脚本、自定义代码）用它推进子树。 */
export interface LongTaskChildStage
  extends Pick<LongTaskStageContext<never>, 'log' | 'warn' | 'artifact' | 'link' | 'need' | 'skip' | 'child'> {
  readonly id: string;
  readonly title: string;
  readonly workspace: string;
  readonly runId: string;
  readonly session?: string | undefined;
  readonly signal: AbortSignal;
  readonly human?: HumanWaitPort | undefined;
  enter(): void;
  done(output?: { readonly artifacts?: readonly LongTaskArtifact[]; readonly links?: readonly LongTaskLink[] }): void;
  fail(why: string): void;
  retry(): void;
}

/** 一个阶段执行体拿到的上下文。 */
export interface LongTaskStageContext<S = unknown> {
  readonly id: string;
  readonly title: string;
  readonly workspace: string;
  readonly runId: string;
  readonly session?: string | undefined;
  readonly payload: unknown;
  readonly signal: AbortSignal;
  readonly human?: HumanWaitPort | undefined;
  readonly attempt: number;
  readonly state: S;
  readonly results: Readonly<Record<string, unknown>>;
  log(text: string, links?: readonly LongTaskLink[]): void;
  warn(text: string, links?: readonly LongTaskLink[]): void;
  artifact(item: LongTaskArtifact): void;
  link(item: LongTaskLink): void;
  need(intervention: LongTaskIntervention, handlers?: LongTaskNeedHandlers): void;
  skip(reason?: string): void;
  child(id: string, title: string): LongTaskChildStage;
}

/** 一个阶段怎么跑：id/title 由定义给，attempts 是总尝试次数，run 的 resolve / throw 就是完成 / 失败。 */
export interface LongTaskStageSpec<S = unknown> {
  readonly id: string;
  readonly title: string;
  readonly attempts?: number | undefined;
  readonly run: (ctx: LongTaskStageContext<S>) => Promise<unknown>;
}

/** 一个任务类型的定义：key 是任务名，stages 可静态给或按 payload 解析。 */
export interface LongTaskTreeDefinition<S = unknown> {
  readonly key: string;
  readonly stoppable: boolean;
  readonly stages:
    | readonly LongTaskStageSpec<S>[]
    | ((payload: unknown) => readonly LongTaskStageSpec<S>[]);
  readonly context?: ((payload: unknown) => S) | undefined;
}

/** 起一趟的入参。 */
export interface LongTaskTreeStart {
  readonly workspace: string;
  readonly target: string;
  readonly payload?: unknown;
  readonly headline?: string | undefined;
  readonly session?: string | undefined;
}

/** 树发生变化时发的事件；stageId 指向被改的那一步（根/整趟不带）。 */
export interface LongTaskTreeChange {
  readonly kind: 'start' | 'stage' | 'stop' | 'settle' | 'seen';
  readonly snapshot: LongTaskSnapshot;
  readonly stageId?: string | undefined;
  readonly by?: string | undefined;
}

export interface LongTaskTreeActions {
  recent(): readonly LongTaskSnapshot[];
  stop(id: string, by?: string): boolean;
  seen(id: string): boolean;
  recheck(id: string, stageId: string): boolean;
  probe?(id: string, stageId: string): HumanWaitProbeResult | Promise<HumanWaitProbeResult> | null;
  confirm?(id: string, stageId: string): boolean;
  answer(id: string, stageId: string, values: Readonly<Record<string, string>>): boolean;
}

/** 一个任务类型的内存注册表；读、停、看、回执、重查都在这里。 */
export interface LongTaskTreeRegistry<S = unknown> extends LongTaskTreeActions {
  readonly key: string;
  readonly stoppable: boolean;
  start(options: LongTaskTreeStart): LongTaskSnapshot;
  rebind(definition: LongTaskTreeDefinition<S>): void;
  snapshot(id: string): LongTaskSnapshot | null;
  current(workspace: string): readonly LongTaskSnapshot[];
  live(): readonly LongTaskSnapshot[];
  onChange(listener: (change: LongTaskTreeChange) => void): () => void;
}

/** 这一趟走到哪了：`done` 是已完成的数量，`total` 是一共多少。 */
export interface LongTaskProgress {
  readonly done: number;
  readonly total: number;
}

/**
 * 进度条上的一段：一个叶子阶段。
 */
export interface LongTaskSegment {
  /** 阶段 id，树内唯一。 */
  readonly id: string;
  /** 阶段标题；段本身不画字，留给 `title` 与后续跳转用。 */
  readonly title: string;
  /** 这一段现在在哪一态。 */
  readonly state: LongTaskStageState;
}

/** 分段进度最多画多少段；超过就退回连续条，避免几十段挤成发丝。 */
export const LONG_TASK_SEGMENT_MAX = 32;

/**
 * 把快照的叶子阶段按深度优先拍成进度段。
 * @param snapshot 一趟长任务的快照。
 * @returns 与 `progress.total` 等长的段。
 */
export function longTaskSegmentsOf(snapshot: LongTaskSnapshot): readonly LongTaskSegment[] {
  const segments: LongTaskSegment[] = [];
  const visit = (stages: readonly LongTaskStage[]): void => {
    for (const stage of stages) {
      if (stage.children.length === 0) {
        segments.push({ id: stage.id, title: stage.title, state: stage.state });
        continue;
      }
      visit(stage.children);
    }
  };
  visit(snapshot.stages);
  return segments;
}

/** 进度是否可用：两个有限数、`total > 0`、`done` 落在 `[0, total]`。 */
export function longTaskStageById(
  stages: readonly LongTaskStage[],
  id: string,
): LongTaskStage | null {
  for (const stage of stages) {
    if (stage.id === id) return stage;
    const found = longTaskStageById(stage.children, id);
    if (found !== null) return found;
  }
  return null;
}

export function longTaskDeepestStage(
  stages: readonly LongTaskStage[],
  test: (stage: LongTaskStage) => boolean,
): LongTaskStage | null {
  let best: LongTaskStage | null = null;
  let bestDepth = -1;
  const visit = (rows: readonly LongTaskStage[], depth: number): void => {
    for (const stage of rows) {
      if (test(stage) && depth >= bestDepth) {
        best = stage;
        bestDepth = depth;
      }
      visit(stage.children, depth + 1);
    }
  };
  visit(stages, 0);
  return best;
}

export function longTaskProgressIsValid(progress: LongTaskProgress): boolean {
  const { done, total } = progress;
  return Number.isFinite(done) && Number.isFinite(total) && total > 0 && done >= 0 && done <= total;
}

/** 把进度折成 0..100 的百分比；没给或不合法回 `null`。 */
export function longTaskProgressPercent(progress: LongTaskProgress | undefined): number | null {
  if (progress === undefined || !longTaskProgressIsValid(progress)) return null;
  return (progress.done / progress.total) * 100;
}

export const LONG_TASK_LINK_MAX = 5;

export const LONG_TASK_ARTIFACT_MAX = 5;

/** 单元的长任务读口路由。 */
export function runsRouteOf(unit: string): string {
  return `${unit}/runs`;
}

/** 「看过了」那条写路由。 */
export function seenRouteOf(unit: string): string {
  return `${unit}/runs/seen`;
}

/** 停止那条写路由。 */
export function stopRouteOf(unit: string): string {
  return `${unit}/runs/stop`;
}

/** 重查那条写路由。 */
export function recheckRouteOf(unit: string): string {
  return `${unit}/runs/recheck`;
}

/** 回执那条写路由。 */
export function answerRouteOf(unit: string): string {
  return `${unit}/runs/answer`;
}

/** 有长任务在跑时的轮询间隔（毫秒）。 */
export const LONG_TASK_POLL_MS = 1500;

/** 没有长任务时的轮询间隔（毫秒）。 */
export const LONG_TASK_IDLE_MS = 10_000;

/** 算这次该隔多久再问一次长任务。 */
export function longTaskPollMs(live: boolean, override?: number | undefined): number {
  if (override !== undefined) return override;
  return live ? LONG_TASK_POLL_MS : LONG_TASK_IDLE_MS;
}

/** 把整趟状态折成状态点的那一档。 */
export type LongTaskDot = 'ongoing' | 'done' | 'error' | 'idle';

export function longTaskDot(status: LongTaskTreeStatus): LongTaskDot {
  if (status === 'ok') return 'done';
  if (status === 'failed') return 'error';
  if (status === 'running' || status === 'stopping' || status === 'needs-human') return 'ongoing';
  return 'idle';
}

/** 列表里的四个组，按紧迫度从高到低。 */
export type LongTaskGroup = 'needs' | 'running' | 'problem' | 'settled';

/** 组的固定顺序。 */
export const LONG_TASK_GROUP_ORDER: readonly LongTaskGroup[] = [
  'needs',
  'running',
  'problem',
  'settled',
];

/** 把整趟状态折成列表里的组。 */
export function longTaskGroupOf(status: LongTaskTreeStatus): LongTaskGroup {
  if (status === 'needs-human') return 'needs';
  if (status === 'running' || status === 'stopping') return 'running';
  if (status === 'failed') return 'problem';
  return 'settled';
}

/** 这一趟还在不在跑。 */
export function longTaskIsLive(status: LongTaskTreeStatus): boolean {
  return status === 'running' || status === 'stopping' || status === 'needs-human';
}

/** 这一趟停在等人（要人工处理才能往下走）。 */
export function longTaskWaitingOf(status: LongTaskTreeStatus): boolean {
  return status === 'needs-human';
}

/** 这一趟已经了结，不会自己再动。 */
export function longTaskSettledOf(status: LongTaskTreeStatus): boolean {
  return status === 'ok' || status === 'failed' || status === 'stopped';
}

/** 一条长任务在列表里的身份。 */
export interface LongTaskRowIdentity {
  readonly unit: string;
  readonly workspace: string;
  readonly target: string;
  readonly status: LongTaskTreeStatus;
  readonly at?: string | undefined;
  readonly startedAt?: string | undefined;
}

function longTaskRowStampOf(row: LongTaskRowIdentity): string {
  return row.at ?? row.startedAt ?? '';
}

/** 把同一 `(unit, workspace, target)` 的多趟折成一趟：活着的优先，否则最新的。 */
export function longTaskRowsCollapsed<T extends LongTaskRowIdentity>(rows: readonly T[]): T[] {
  const byTask = new Map<string, T>();
  for (const row of rows) {
    const key = [row.unit, row.workspace, row.target].join('\u0000');
    const existing = byTask.get(key);
    if (existing === undefined) {
      byTask.set(key, row);
      continue;
    }
    const live = longTaskIsLive(row.status) ? 1 : 0;
    const liveExisting = longTaskIsLive(existing.status) ? 1 : 0;
    const newer =
      live > liveExisting ||
      (live === liveExisting && longTaskRowStampOf(row) > longTaskRowStampOf(existing));
    if (newer) byTask.set(key, row);
  }
  return [...byTask.values()];
}

/** 停止钮的三档：没上膛 / 上了膛 / 请求在飞。 */
export type LongTaskStopStage = 'idle' | 'armed' | 'busy';

/** 算停止钮现在在哪一档。 */
export function longTaskStopStage(state: {
  readonly armed: boolean;
  readonly busy: boolean;
}): LongTaskStopStage {
  if (state.busy) return 'busy';
  return state.armed ? 'armed' : 'idle';
}

/** 按一下该干什么。 */
export function longTaskStopPress(stage: LongTaskStopStage): 'arm' | 'fire' | 'ignore' {
  if (stage === 'busy') return 'ignore';
  return stage === 'armed' ? 'fire' : 'arm';
}

/** 上膛后多久自己落膛（毫秒）。 */
export const LONG_TASK_STOP_ARM_MS = 3000;
