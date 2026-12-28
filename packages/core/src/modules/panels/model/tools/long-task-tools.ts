import { text as str } from '@dsh-workbench/shared/host';
import { panelsToolDefinitionOf, toolRegistryOf } from './tool-registry-guard';
import type { DshHostContext, DshToolOutputDefinition, DshToolRunContext } from '@dsh-workbench/shared/host';
import type { LongTaskSnapshot, LongTaskTreeRuns } from '@dsh-workbench/shared/host';
import { longTaskDeepestStage, pathWithinFolder, sessionIdOf, stopLongTaskOf } from '@dsh-workbench/shared/host';
import { LONG_TASKS_LIST_TOOL, LONG_TASKS_STOP_TOOL } from '../../unit';
import { effectiveWorkspaceOf } from '@/shared/api/host/workbench/workspace-root';
import { passParse } from './tool-params';
import type { LongTaskRunsLookup, PanelsToolDescriptor } from './tool-descriptor';
import { stopVerdictFor } from '../approval/approval';

export type { LongTaskRunsLookup } from './tool-descriptor';

const STATUS_WORDS: Readonly<Record<string, string>> = {
  running: '运行中',
  stopping: '停止中',
  'needs-human': '待处理',
  stopped: '已停止',
  ok: '已完成',
  failed: '失败',
};

const NO_WORKSPACE = '读不到当前会话所在的工作区。长任务按工作区记录，无法读取。';

const NO_RUNS =
  '当前工作区没有运行中的长任务，也没有十分钟内刚结束的。' +
  '要起一趟长任务，调对应模块的工具。';

const NO_ARGS = '需要 unit 与 id（都从 workbench_long_tasks_list 取）。';
const NO_RUN = '没有这条长任务：unit 与 id 不匹配；先用 workbench_long_tasks_list 核对。';

const LIST_OUTPUT: DshToolOutputDefinition = {
  schema: {
    type: 'object',
    properties: {
      text: { type: 'string' },
      runs: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            unit: { type: 'string' },
            id: { type: 'string' },
            target: { type: 'string' },
            status: { type: 'string' },
          },
          additionalProperties: true,
        },
      },
    },
    additionalProperties: true,
  },
  render: (_args: unknown, value: unknown) => [
    {
      type: 'text',
      text:
        typeof (value as { text?: unknown } | null)?.text === 'string'
          ? (value as { text: string }).text
          : JSON.stringify(value),
    },
  ],
};

const STOP_OUTPUT: DshToolOutputDefinition = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' }, stopped: { type: 'boolean' } },
    additionalProperties: true,
  },
  render: (_args: unknown, value: unknown) => [
    {
      type: 'text',
      text:
        typeof (value as { text?: unknown } | null)?.text === 'string'
          ? (value as { text: string }).text
          : JSON.stringify(value),
    },
  ],
};

interface ListedRun {
  readonly unit: string;
  readonly id: string;
  readonly target: string;
  readonly status: string;
  readonly step: string;
  readonly intervention: string;
  readonly session: string;
}

function arg(raw: unknown, key: string): string {
  return str(typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>)[key] : undefined);
}

function statusWord(status: string): string {
  return STATUS_WORDS[status] ?? status;
}

function originOf(session: string, caller: string | null): string {
  if (session === '') return '用户发起';
  return session === caller ? '本会话发起' : '其他会话发起';
}

function listedOf(unit: string, snapshot: LongTaskSnapshot): ListedRun {
  const waiting = longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'waiting');
  const failed = longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'failed');
  const current =
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'running') ??
    waiting ??
    longTaskDeepestStage(snapshot.stages, (stage) => stage.state === 'stopped') ??
    failed;
  return {
    unit,
    id: snapshot.id,
    target: snapshot.target,
    status: snapshot.status,
    step: current?.title ?? failed?.why ?? '',
    intervention: waiting?.intervention?.title ?? '',
    session: snapshot.session ?? '',
  };
}

function currentRunsOf(facade: LongTaskTreeRuns, workspace: string): readonly LongTaskSnapshot[] {
  const exact = facade.current(workspace);
  const ids = new Set(exact.map((snapshot) => snapshot.id));
  const targets = new Set(exact.map((snapshot) => snapshot.target));
  const extra = facade.recent().filter((snapshot) => {
    if (ids.has(snapshot.id) || targets.has(snapshot.target)) return false;
    if (!(workspace === snapshot.workspace || pathWithinFolder(workspace, snapshot.workspace))) {
      return false;
    }
    targets.add(snapshot.target);
    return true;
  });
  return [...exact, ...extra];
}

function listed(runs: LongTaskRunsLookup | undefined, workspace: string): readonly ListedRun[] {
  const out: ListedRun[] = [];
  for (const [unit, facade] of runs?.() ?? []) {
    for (const snapshot of currentRunsOf(facade, workspace)) out.push(listedOf(unit, snapshot));
  }
  return out;
}

function lineOf(run: ListedRun, index: number, caller: string | null): string {
  const parts = [
    run.unit,
    run.target,
    statusWord(run.status),
    run.step,
    run.intervention === '' ? '' : '待用户处理：' + run.intervention,
    run.id === '' ? '' : 'id=' + run.id,
    originOf(run.session, caller),
  ];
  return String(index + 1) + '. ' + parts.filter((part) => part !== '').join(' · ');
}

function renderList(runs: readonly ListedRun[], workspace: string, caller: string | null): string {
  if (runs.length === 0) return NO_RUNS;
  return [
    '当前工作区：' + workspace,
    ...runs.map((run, index) => lineOf(run, index, caller)),
  ].join('\n');
}

export interface LongTaskToolRuntime {
  readonly ctx: DshHostContext;
  readonly longTaskRuns?: LongTaskRunsLookup | undefined;
}

export const longTaskToolDescriptors: readonly PanelsToolDescriptor<LongTaskToolRuntime>[] = [
  {
    name: LONG_TASKS_LIST_TOOL,
    writes: false,
    description:
      '查看当前工作区运行中的长任务（十分钟内结束的也算）；待处理的行写明用户需要做什么，停止用 workbench_long_tasks_stop。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: LIST_OUTPUT,
    async execute(_raw: unknown, exec: DshToolRunContext, runtime: LongTaskToolRuntime) {
      const workspace = await effectiveWorkspaceOf(runtime.ctx, exec);
      if (workspace === null) return { runs: [], text: NO_WORKSPACE };
      const runs = listed(runtime.longTaskRuns, workspace);
      return { runs, text: renderList(runs, workspace, sessionIdOf(exec)) };
    },
  },
  {
    name: LONG_TASKS_STOP_TOOL,
    writes: true,
    description:
      '停止长任务（unit 与 id 取自 workbench_long_tasks_list）。只对声明可停止的模块发中断信号：' +
      '请求后进入停止中，完成后才算已停止。',
    parameters: {
      type: 'object',
      properties: {
        unit: { type: 'string', description: '长任务所属的模块标识（如 inventory）。' },
        id: { type: 'string', description: '长任务 id（列表中 id= 后的值）。' },
      },
      required: ['unit', 'id'],
      additionalProperties: false,
    },
    output: STOP_OUTPUT,
    parse: passParse,
    approval(call, deps) {
      return stopVerdictFor(call, deps.longTaskRuns);
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: LongTaskToolRuntime) {
      const unit = arg(raw, 'unit');
      const id = arg(raw, 'id');
      if (unit === '' || id === '') return { text: NO_ARGS, stopped: false };
      const facade = runtime.longTaskRuns?.().get(unit);
      if (facade === undefined) return { text: NO_RUN, stopped: false };
      const workspace = await effectiveWorkspaceOf(runtime.ctx, exec);
      const outcome = stopLongTaskOf({
        runs: facade,
        unit,
        id,
        workspace,
        by: sessionIdOf(exec) ?? undefined,
      });
      if (outcome.kind === 'stopped') {
        return {
          text:
            '已请求停止：' +
            outcome.unit +
            ' · ' +
            outcome.target +
            '（' +
            outcome.id +
            '）。模块完成之后才会变成已停止。',
          stopped: true,
        };
      }
      if (outcome.kind === 'missing-id') return { text: NO_ARGS, stopped: false };
      if (outcome.kind === 'not-found') return { text: NO_RUN, stopped: false };
      if (outcome.kind === 'no-workspace' || outcome.kind === 'out-of-workspace') {
        return {
          text: '这条长任务不在当前工作区（位于 ' + outcome.workspace + '），未执行停止。',
          stopped: false,
        };
      }
      if (outcome.kind === 'already-stopping') {
        return {
          text:
            '这条长任务正在停止（' +
            outcome.unit +
            ' · ' +
            outcome.target +
            '）；完成后状态变为已停止，无需重复调用。',
          stopped: false,
        };
      }
      if (outcome.kind === 'not-stoppable') {
        return { text: '这条长任务无法停止：模块没有接中断信号，只能等它运行结束。', stopped: false };
      }
      return {
        text: '这条长任务已不在运行（' + statusWord(outcome.status) + '），未重复执行。',
        stopped: false,
      };
    },
  },
];

export function registerLongTaskTools(
  ctx: DshHostContext,
  longTaskRuns?: LongTaskRunsLookup | undefined,
): Array<() => void> {
  const tools = toolRegistryOf(ctx, '跳过工作台长任务工具注册');
  if (tools === undefined) return [];
  const runtime: LongTaskToolRuntime = {
    ctx,
    ...(longTaskRuns === undefined ? {} : { longTaskRuns }),
  };
  return longTaskToolDescriptors.map((descriptor) =>
    tools.register(panelsToolDefinitionOf(descriptor, runtime)),
  );
}
