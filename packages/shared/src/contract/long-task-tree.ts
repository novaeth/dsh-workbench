import type {
  LongTaskArtifact,
  LongTaskIntervention,
  LongTaskLink,
  LongTaskProgress,
} from './long-task.js';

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
  /** 树内路径，例如 release.build；由父阶段 id 与本地 id 拼成。 */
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
  readonly why?: string | undefined;
  readonly children: readonly LongTaskStage[];
}

/** 一趟长任务的快照：整棵树、根上的链接/产出/过程、派生状态与进度。 */
export interface LongTaskSnapshot {
  readonly id: string;
  readonly key: string;
  readonly workspace: string;
  readonly target: string;
  readonly headline?: string | undefined;
  readonly status: LongTaskTreeStatus;
  readonly progress: LongTaskProgress;
  readonly stages: readonly LongTaskStage[];
  readonly root: {
    readonly events: readonly LongTaskStageEvent[];
    readonly artifacts: readonly LongTaskArtifact[];
    readonly links: readonly LongTaskLink[];
  };
  readonly startedAt: string;
  readonly at: string;
  readonly session?: string | undefined;
  readonly seen: boolean;
}

/** 等待阶段上的两个可选动作：只请模块再看一眼 / 交回执。 */
export interface LongTaskNeedHandlers {
  readonly recheck?: (() => void) | undefined;
  readonly answer?: ((values: Readonly<Record<string, string>>) => void) | undefined;
}

/** 整趟级的写入口：根上的过程、产出、链接。 */
export interface LongTaskRootScope {
  log(text: string, links?: readonly LongTaskLink[]): void;
  warn(text: string, links?: readonly LongTaskLink[]): void;
  artifact(item: LongTaskArtifact): void;
  link(item: LongTaskLink): void;
}

/** 一个阶段挂上来的子阶段句柄；执行器（桥、脚本、自定义代码）用它推进子树。 */
export interface LongTaskChildStage {
  /** 完整路径。 */
  readonly id: string;
  readonly title: string;
  readonly workspace: string;
  readonly runId: string;
  readonly session?: string | undefined;
  readonly signal: AbortSignal;
  enter(): void;
  log(text: string, links?: readonly LongTaskLink[]): void;
  warn(text: string, links?: readonly LongTaskLink[]): void;
  artifact(item: LongTaskArtifact): void;
  link(item: LongTaskLink): void;
  need(intervention: LongTaskIntervention, handlers?: LongTaskNeedHandlers): void;
  done(output?: { readonly artifacts?: readonly LongTaskArtifact[]; readonly links?: readonly LongTaskLink[] }): void;
  fail(why: string): void;
  skip(reason?: string): void;
  retry(): void;
  child(id: string, title: string): LongTaskChildStage;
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
  readonly attempt: number;
  readonly state: S;
  readonly results: Readonly<Record<string, unknown>>;
  readonly root: LongTaskRootScope;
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
  readonly kind: 'start' | 'stage' | 'root' | 'stop' | 'settle' | 'seen';
  readonly snapshot: LongTaskSnapshot;
  readonly stageId?: string | undefined;
  readonly by?: string | undefined;
}

/** 一个任务类型的内存注册表；读、停、看、回执、重查都在这里。 */
export interface LongTaskTreeRegistry<S = unknown> {
  readonly key: string;
  readonly stoppable: boolean;
  start(options: LongTaskTreeStart): LongTaskSnapshot;
  rebind(definition: LongTaskTreeDefinition<S>): void;
  snapshot(id: string): LongTaskSnapshot | null;
  current(workspace: string): readonly LongTaskSnapshot[];
  live(): readonly LongTaskSnapshot[];
  recent(): readonly LongTaskSnapshot[];
  stop(id: string, by?: string): boolean;
  seen(id: string): boolean;
  recheck(id: string, stageId: string): boolean;
  answer(id: string, stageId: string, values: Readonly<Record<string, string>>): boolean;
  onChange(listener: (change: LongTaskTreeChange) => void): () => void;
}
