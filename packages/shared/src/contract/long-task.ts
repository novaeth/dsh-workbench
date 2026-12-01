import dayjs from 'dayjs';

/**
 * 一条长任务的七种态；`stopping` 是已经请求停止、生产方还没收尾的那一段。
 * `needs-human`、旧的 `needs-login` 与 `stopping` 都跟 `running` 一样算还没结束；
 * `stopped` 是生产方确认停完（或用户发起新的一趟时被结算掉）。
 */
export type LongTaskStatus =
  | 'running'
  | 'stopping'
  | 'needs-human'
  | 'needs-login'
  | 'stopped'
  | 'ok'
  | 'failed';

/**
 * 人工干预节点里的一个动作：打开一个地址，或复制一段文字。
 * `label` 不给就用外壳的词（去处理 / 复制）。
 */
export type LongTaskInterventionAction =
  | { readonly kind: 'open-url'; readonly url: string; readonly label?: string | undefined }
  | { readonly kind: 'copy'; readonly text: string; readonly label?: string | undefined };

/**
 * 一条「去哪看」的链接：步骤行尾或行进尾部。
 * `text` 是模块写好的字（宿主侧没有 `t`），外壳只放行 `http(s)`。
 */
export interface LongTaskLink {
  readonly href: string;
  readonly text: string;
}

export const LONG_TASK_LINK_MAX = 3;

/**
 * 这一趟制造出来的一件东西：`text` 是名字，`href` 是去哪取（只认 http(s)），
 * `sha` 是摘要（只给复制，不进流水线），`meta` 是一句补充（大小 / 平台 / 完成时间）。
 * 与「相关链接」分开：产出是结果，链接是入口。
 */
export interface LongTaskArtifact {
  readonly text: string;
  readonly href?: string | undefined;
  readonly sha?: string | undefined;
  readonly meta?: string | undefined;
}

export const LONG_TASK_ARTIFACT_MAX = 3;

export const LONG_TASK_HISTORY_MAX = 20;

export const LONG_TASK_HEADLINE_MAX = 80;

export const LONG_TASK_INTERVENTION_TITLE_MAX = 60;

export const LONG_TASK_INTERVENTION_HINT_MAX = 120;

export const LONG_TASK_WHY_MAX = 300;

/**
 * 这一趟走到哪了：`done` 是已完成的数量，`total` 是一共多少。
 * 没有单位词 —— 外壳只画 `3/7` 与一根条；「步」还是「项」由模块自己在步骤文案里说。
 */
export interface LongTaskProgress {
  readonly done: number;
  readonly total: number;
}

/**
 * 进度是否可用：两个有限数、`total > 0`、`done` 落在 `[0, total]`。
 * 不合法的进度一律当作「没有进度」，界面上不画条 —— 不夹到边界，免得把坏数字画成好数字。
 * @param progress 模块或注册表给的进度。
 * @returns 可用为 `true`。
 */
export function longTaskProgressIsValid(progress: LongTaskProgress): boolean {
  const { done, total } = progress;
  return Number.isFinite(done) && Number.isFinite(total) && total > 0 && done >= 0 && done <= total;
}

/**
 * 计划里的一步：`id` 与步骤事件里的 `stepId` 对齐，`title` 只是给展开里那行用的名字。
 */
export interface LongTaskPlanStep {
  readonly id: string;
  readonly title?: string | undefined;
}

/**
 * 这一趟打算走几步：给步骤表（能顺带列出没开始的步骤），或只给个数。
 * 数字由外壳从步骤事件自己数，模块不报 `done`。
 */
export type LongTaskPlan =
  | { readonly steps: readonly LongTaskPlanStep[] }
  | { readonly total: number };

/**
 * 计划的总步数；两种写法都认，`total` 不合法时回 0（当作没有计划）。
 * @param plan 模块声明的计划。
 * @returns 步数。
 */
export function longTaskPlanTotalOf(plan: LongTaskPlan): number {
  const total = 'steps' in plan ? plan.steps.length : plan.total;
  return Number.isFinite(total) && total > 0 ? total : 0;
}

/**
 * 计划里的步骤表；只给了个数的那种回空表（列不出没开始的步骤）。
 * @param plan 模块声明的计划。
 * @returns 步骤表。
 */
export function longTaskPlanStepsOf(plan: LongTaskPlan): readonly LongTaskPlanStep[] {
  return 'steps' in plan ? plan.steps : [];
}

/**
 * 把进度折成 0..100 的百分比，供那根条用。
 * @param progress 进度；没给就当没有进度。
 * @returns 百分比；没给或不合法回 `null`。
 */
export function longTaskProgressPercent(progress: LongTaskProgress | undefined): number | null {
  if (progress === undefined || !longTaskProgressIsValid(progress)) return null;
  return (progress.done / progress.total) * 100;
}

/**
 * 回执字段的输入类型：`text` 明文，`secret` 密码框（值同样只回给模块）。
 */
export type LongTaskInterventionFieldKind = 'text' | 'secret';

/**
 * 人工干预节点里的一项结构化回执：让人填一个值，提交后原样交给模块。
 * 字段是给人填的回执，值只回给模块 —— 绝不进快照、不进 agent 可读处，密钥类用 `kind: 'secret'`。
 */
export interface LongTaskInterventionField {
  readonly key: string;
  readonly label: string;
  readonly kind?: LongTaskInterventionFieldKind | undefined;
  readonly placeholder?: string | undefined;
  readonly required?: boolean | undefined;
}

/**
 * 一轮「要人处理」：要人做什么、为什么、去哪做；需要人填回执时带上 `fields` / `submitLabel`。
 * 步骤带上它，这一趟就停在 `needs-human`；下一条不带它的步骤表示继续跑。
 * 字段是给人填的回执，值只回给模块 —— 绝不进快照、不进 agent 可读处。
 */
export interface LongTaskIntervention {
  readonly title: string;
  readonly hint?: string | undefined;
  readonly actions?: readonly LongTaskInterventionAction[] | undefined;
  readonly fields?: readonly LongTaskInterventionField[] | undefined;
  readonly submitLabel?: string | undefined;
}

/**
 * 长任务步骤流里的一行：kind 定样式；带 `intervention` 的那一步是人工干预节点。
 * `loginUrl` 是旧的登录节点（deprecated，用 `intervention` 的 `open-url` 动作代替），保留到下一个主版本。
 */
export interface LongTaskStep {
  readonly kind: 'start' | 'succeed' | 'fail' | 'info' | 'warn';
  readonly text: string;
  readonly stepId?: string | undefined;
  readonly attempt?: number | undefined;
  readonly links?: readonly LongTaskLink[] | undefined;
  readonly intervention?: LongTaskIntervention | undefined;
  readonly loginUrl?: string | undefined;
}

/**
 * 快照里的结构化步骤行：`kind` 定颜色、`text` 是文案、`links` 是这条记录的去处。
 * 与 `steps: string[]` 同源、同去重、同上限；旧消费者照旧读 `steps`。
 */
export interface LongTaskStepRow {
  readonly kind: LongTaskStep['kind'];
  readonly text: string;
  readonly stepId?: string | undefined;
  readonly attempt?: number | undefined;
  readonly links?: readonly LongTaskLink[] | undefined;
  readonly at?: string | undefined;
}

/**
 * 单元的长任务读口路由。
 * @param unit 单元 id。
 * @returns <unit>/runs。
 */
export function runsRouteOf(unit: string): string {
  return `${unit}/runs`;
}

/**
 * 「看过了」那条写路由（走 actions 通道的资源名）：`<单元>/runs/seen`。
 * 收尾后由外壳在列表把它渲染出来时发，清掉工作区选择器与会话行上的「已完成」提示。
 * @param unit 单元 id。
 * @returns <单元>/runs/seen。
 */
export function seenRouteOf(unit: string): string {
  return `${unit}/runs/seen`;
}

/**
 * 停止那条写路由（走 actions 通道的资源名）：`<单元>/runs/stop`。
 * @param unit 单元 id。
 * @returns <unit>/runs/stop。
 */
export function stopRouteOf(unit: string): string {
  return `${unit}/runs/stop`;
}

/**
 * 重查那条写路由（走 actions 通道的资源名）：`<单元>/runs/recheck`。
 * 用户在人工干预节点上按「我处理完了」时发它：只请模块再看一眼，外壳不承诺恢复。
 * @param unit 单元 id。
 * @returns <单元>/runs/recheck。
 */
export function recheckRouteOf(unit: string): string {
  return `${unit}/runs/recheck`;
}

/**
 * 回执那条写路由（走 actions 通道的资源名）：`<单元>/runs/answer`。
 * 用户在人工干预节点上填完结构化回执后发它：值只回给模块，外壳不落快照、不进事实。
 * @param unit 单元 id。
 * @returns <单元>/runs/answer。
 */
export function answerRouteOf(unit: string): string {
  return `${unit}/runs/answer`;
}

/**
 * 长任务读口回的载荷：一串 run，形状由模块自己定，外壳只透传。
 */
export interface LongTasksPayload {
  readonly runs: readonly Readonly<Record<string, unknown>>[];
}

/**
 * 有长任务在跑时的轮询间隔（毫秒）。
 */
export const LONG_TASK_POLL_MS = 1500;

/**
 * 没有长任务时的轮询间隔（毫秒），比在跑那一档大一个量级。
 */
export const LONG_TASK_IDLE_MS = 10_000;

/**
 * 算这次该隔多久再问一次长任务。
 * @param live 是否有在跑的长任务。
 * @param override 调用点指定的间隔；给了就用它，不再看 live。
 * @returns 毫秒：有活 1500，没活 10000。
 */
export function longTaskPollMs(live: boolean, override?: number | undefined): number {
  if (override !== undefined) return override;
  return live ? LONG_TASK_POLL_MS : LONG_TASK_IDLE_MS;
}

/**
 * 从读口状态里取 run 列表。
 * @param state 读口状态；value 还没到就按空算。
 * @returns 一串 run（形状由调用点自己判），没有就给空数组。
 */
export function longTaskRunsOf<T>(state: {
  readonly phase?: string | undefined;
  readonly value?: LongTasksPayload | undefined;
}): readonly T[] {
  return (state.value?.runs ?? []) as readonly T[];
}

/**
 * 把长任务态折成状态点的那一档。
 * @param status 长任务的七种态。
 * @returns ongoing / done / error / idle；running / stopping / needs-human / needs-login 都算进行中；`stopped` 落进 idle —— 灰点：不是成功、不是出错，是停完或用户按停的。
 */
export function longTaskDot(status: LongTaskStatus): 'ongoing' | 'done' | 'error' | 'idle' {
  if (status === 'ok') return 'done';
  if (status === 'failed') return 'error';
  if (
    status === 'running' ||
    status === 'stopping' ||
    status === 'needs-human' ||
    status === 'needs-login'
  ) {
    return 'ongoing';
  }
  return 'idle';
}

/**
 * 把长任务态折成标签的色档：要人处理与停止中最响，在跑其次，失败用错误色，完成用成功色，停完只剩一档灰。
 * @param status 长任务的七种态。
 * @returns `Tag` 的 `tone`；`stopped` 落 `quiet`。
 */
export function longTaskStateTone(
  status: LongTaskStatus,
): 'neutral' | 'info' | 'warning' | 'danger' | 'success' | 'quiet' {
  if (status === 'needs-human' || status === 'needs-login' || status === 'stopping') return 'warning';
  if (status === 'running') return 'info';
  if (status === 'failed') return 'danger';
  if (status === 'ok') return 'success';
  return 'quiet';
}

/**
 * 列表里的四个组，按紧迫度从高到低：要人处理、在跑、出问题、刚结束。
 */
export type LongTaskGroup = 'needs' | 'running' | 'problem' | 'settled';

/**
 * 组的固定顺序；列表按它排，不按工作区。
 */
export const LONG_TASK_GROUP_ORDER: readonly LongTaskGroup[] = [
  'needs',
  'running',
  'problem',
  'settled',
];

/**
 * 把七态折成列表里的组。
 * @param status 长任务的七种态。
 * @returns `needs`（needs-human / needs-login）、`running`（含 stopping）、`problem`（failed）或 `settled`（ok / stopped）。
 */
export function longTaskGroupOf(status: LongTaskStatus): LongTaskGroup {
  if (status === 'needs-human' || status === 'needs-login') return 'needs';
  if (status === 'running' || status === 'stopping') return 'running';
  if (status === 'failed') return 'problem';
  return 'settled';
}

/**
 * 行右列那**一个**指标：百分比、已跑多久、已等多久、多久以前。
 * 只给形状与毫秒数 —— 文案由调用点的词表出，契约层没有 `t`。
 */
export type LongTaskTrail =
  | { readonly kind: 'running'; readonly ms: number }
  | { readonly kind: 'waiting'; readonly ms: number }
  | { readonly kind: 'ago'; readonly ms: number };

function isoMs(value: string | undefined): number {
  return value === undefined ? Number.NaN : dayjs(value).valueOf();
}

/**
 * 算行右列该显示哪一个指标。
 * 右列**只放时间**：在跑显示已跑，要人处理显示已等（从最近一次更新起算，缺 `at` 退回开始时间），
 * 结束的显示多久以前。进度不进右列 —— 它靠行底那根条与 `3/7` 说。
 * 时间戳缺失、非法或落在未来一律 `null`（右列留空，不挪标题）。
 * @param row 这一趟的态与两个时间戳。
 * @param now 基准时间（毫秒），由调用点注入以便纯渲染。
 * @returns 指标；算不出给 `null`。
 */
export function longTaskTrailOf(
  row: {
    readonly status: LongTaskStatus;
    readonly startedAt?: string | undefined;
    readonly at?: string | undefined;
  },
  now: number,
): LongTaskTrail | null {
  if (!Number.isFinite(now)) return null;
  const started = isoMs(row.startedAt);
  const at = isoMs(row.at);
  if (row.status === 'running' || row.status === 'stopping') {
    const ms = now - started;
    return Number.isFinite(ms) && ms >= 0 ? { kind: 'running', ms } : null;
  }
  if (row.status === 'needs-human' || row.status === 'needs-login') {
    const since = Number.isFinite(at) ? at : started;
    const ms = now - since;
    return Number.isFinite(ms) && ms >= 0 ? { kind: 'waiting', ms } : null;
  }
  const ms = now - at;
  return Number.isFinite(ms) && ms >= 0 ? { kind: 'ago', ms } : null;
}

/**
 * 这一趟还在不在跑（`running`、`stopping`、`needs-human` 与 `needs-login` 都算）。
 * 卡片要判"这一行要不要摆停止钮""这套环境里有没有活着的跑"时用这个 —— **不是** `longTaskDot`：
 * 那一件是状态点的**长相**（四档），归 `LongTaskRow` 自己用，不该被调用点拿去当判据。
 * @param status 长任务的七种态。
 * @returns 还在跑 `true`；成功 / 失败 / 停完都是 `false`。
 */
export function longTaskIsLive(status: LongTaskStatus): boolean {
  return (
    status === 'running' ||
    status === 'stopping' ||
    status === 'needs-human' ||
    status === 'needs-login'
  );
}

/**
 * 一条长任务在列表里的身份：谁的、哪个工作区、哪个目标。
 */
export interface LongTaskRowIdentity {
  readonly unit: string;
  readonly workspace: string;
  readonly target: string;
  readonly status: LongTaskStatus;
  readonly at?: string | undefined;
  readonly startedAt?: string | undefined;
}

function longTaskRowStampOf(row: LongTaskRowIdentity): string {
  return row.at ?? row.startedAt ?? '';
}

/**
 * 把同一 `(unit, workspace, target)` 的多趟折成一趟：活着的优先，否则最新的（`at`，缺了退回 `startedAt`）。
 * 外壳读口与 dev 夹具共用这一份，别各写一套。
 * @param rows 一批外壳行。
 * @returns 每个目标只剩一趟，顺序按第一次出现。
 */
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

/**
 * 停止钮的三档：没上膛 / 上了膛 / 请求在飞。
 */
export type LongTaskStopStage = 'idle' | 'armed' | 'busy';

/**
 * 算停止钮现在在哪一档。
 * @param state armed = 已经按过第一下、在等第二下；busy = 停止请求已经在飞。
 * @returns busy 优先（在飞时按不动），其次 armed，否则 idle。
 */
export function longTaskStopStage(state: {
  readonly armed: boolean;
  readonly busy: boolean;
}): LongTaskStopStage {
  if (state.busy) return 'busy';
  return state.armed ? 'armed' : 'idle';
}

/**
 * 按一下该干什么：第一次只上膛（'arm'），上了膛再按才真发（'fire'），在飞时按不动（'ignore'）。
 * @param stage 现在这一档（先过 `longTaskStopStage`）。
 * @returns 'arm' / 'fire' / 'ignore'，调用点照它上膛、落膛加发请求、或什么都不做。
 */
export function longTaskStopPress(stage: LongTaskStopStage): 'arm' | 'fire' | 'ignore' {
  if (stage === 'busy') return 'ignore';
  return stage === 'armed' ? 'fire' : 'arm';
}

/**
 * 上膛后多久自己落膛（毫秒）。3 秒 = dsh 那行现在的取值。
 */
export const LONG_TASK_STOP_ARM_MS = 3000;
