import type { LongTaskTreeStatus } from '../../contract/long-task/tree.js';
import { pathWithinFolder } from '../../lib/workspace/workspace-folders.js';
import type { LongTaskTreeRuns } from './long-task-host.js';

export type LongTaskStopOutcome =
  | { readonly kind: 'stopped'; readonly unit: string; readonly id: string; readonly target: string }
  | { readonly kind: 'missing-id' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'no-workspace'; readonly workspace: string }
  | {
      readonly kind: 'already-stopping';
      readonly unit: string;
      readonly id: string;
      readonly target: string;
    }
  | { readonly kind: 'not-stoppable'; readonly unit: string; readonly id: string; readonly target: string }
  | { readonly kind: 'out-of-workspace'; readonly workspace: string }
  | { readonly kind: 'not-running'; readonly status: LongTaskTreeStatus };

function workspaceHas(root: string, workspace: string): boolean {
  return workspace === root || pathWithinFolder(root, workspace);
}

const STATUS_WORDS: Readonly<Record<string, string>> = {
  running: '运行中',
  stopping: '停止中',
  'needs-human': '待处理',
  stopped: '已停止',
  ok: '已完成',
  failed: '失败',
};

export function longTaskStatusWord(status: string): string {
  return STATUS_WORDS[status] ?? status;
}

export type LongTaskStopReader = 'user' | 'agent';

export interface LongTaskStopVerdict {
  readonly ok: boolean;
  readonly stopped: boolean;
  readonly text: string;
}

function pairOf(outcome: { readonly unit: string; readonly target: string }): string {
  return outcome.unit + ' · ' + outcome.target;
}

export function stopVerdictOf(outcome: LongTaskStopOutcome, reader: LongTaskStopReader): LongTaskStopVerdict {
  const refuse = (text: string): LongTaskStopVerdict => ({ ok: false, stopped: false, text });
  switch (outcome.kind) {
    case 'stopped':
      return {
        ok: true,
        stopped: true,
        text: '已请求停止：' + pairOf(outcome) + '（' + outcome.id + '）。模块完成之后才会变成已停止。',
      };
    case 'missing-id':
      return refuse(
        reader === 'user' ? '没有指明要停哪一趟，请重试。' : '需要 unit 与 id（都从 workbench_long_tasks_list 取）。',
      );
    case 'not-found':
      return refuse(
        reader === 'user'
          ? '没有这条任务，列表可能已经变化。请重新打开面板。'
          : '没有这条长任务：unit 与 id 不匹配；先用 workbench_long_tasks_list 核对。',
      );
    case 'no-workspace':
    case 'out-of-workspace':
      return refuse('这条长任务不在当前工作区（位于 ' + outcome.workspace + '），未执行停止。');
    case 'already-stopping':
      return refuse(
        reader === 'user'
          ? '这条任务正在停止，等它结束后再试。'
          : '这条长任务正在停止（' + pairOf(outcome) + '）；完成后状态变为已停止，无需重复调用。',
      );
    case 'not-stoppable':
      return refuse('这条长任务无法停止：模块没有接中断信号，只能等它运行结束。');
    case 'not-running':
      return refuse(
        reader === 'user'
          ? '这条任务已经结束，不能再停。'
          : '这条长任务已不在运行（' + longTaskStatusWord(outcome.status) + '），未重复执行。',
      );
  }
}

export function stopLongTaskOf(input: {
  readonly runs: LongTaskTreeRuns;
  readonly unit: string;
  readonly id: string;
  readonly workspace: string | null | undefined;
  readonly by?: string | undefined;
}): LongTaskStopOutcome {
  const { runs, unit, id, workspace, by } = input;
  if (id.trim() === '') return { kind: 'missing-id' };
  const snapshot = runs.snapshot(id);
  if (snapshot === null) return { kind: 'not-found' };
  if (workspace === null || workspace === undefined || workspace.trim() === '') {
    return { kind: 'no-workspace', workspace: snapshot.workspace };
  }
  if (!workspaceHas(workspace, snapshot.workspace)) {
    return { kind: 'out-of-workspace', workspace: snapshot.workspace };
  }
  if (snapshot.status === 'stopping') {
    return { kind: 'already-stopping', unit, id, target: snapshot.target };
  }
  if (!runs.stoppableOf(id)) {
    return { kind: 'not-stoppable', unit, id, target: snapshot.target };
  }
  if (!runs.stop(id, by)) return { kind: 'not-running', status: snapshot.status };
  return { kind: 'stopped', unit, id, target: snapshot.target };
}
