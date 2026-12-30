import { longTaskDeepestStage, longTaskStageById } from '@dsh-workbench/shared/host-internal/base';
import type { LongTaskTreeChange } from '@dsh-workbench/shared/host-internal/base';
import {
  deliverDebugNotice,
  noticeMessage,
  type AgentsLookup,
  type NoticeDelivery,
  type NoticeMessage,
} from '../diy/diy-debug-act';
import type { HeldNotices } from '../diy/held-notices';

export const LONG_TASK_NOTICE_KIND = 'workbench-long-task';

export const LONG_TASK_WAIT_NOTICE_KIND = 'workbench-long-task-wait';

const NOTICE_URL = /^https?:\/\//i;

function noticeGate(
  change: LongTaskTreeChange,
  snapshot: LongTaskTreeChange['snapshot'],
): { readonly session: string; readonly target: string } | null {
  const session = snapshot.session;
  if (session === undefined || session === '') return null;
  if (change.by === session) return null;
  return { session, target: snapshot.target };
}

export interface LongTaskStopNotice {
  readonly session: string;
  readonly message: NoticeMessage;
  readonly summary: string;
}

export function longTaskStopNotice(unit: string, change: LongTaskTreeChange): LongTaskStopNotice | null {
  if (change.kind !== 'stop') return null;
  const snapshot = change.snapshot;
  if (snapshot.status !== 'stopping') return null;
  const gate = noticeGate(change, snapshot);
  if (gate === null) return null;
  const { session, target } = gate;
  const summary = '长任务：' + unit + ' 的「' + target + '」已请求停止';
  const who = change.by === undefined ? '用户' : '别的会话';
  const text =
    '［长任务 · ' + unit + '］「' + target + '」已由' + who + '请求停止，模块正在结束；' +
    '不要再按运行中处理。workbench_long_tasks_list 看当前状态（模块结束后才是已停止）。';
  return { session, summary, message: noticeMessage(text, summary, LONG_TASK_NOTICE_KIND) };
}

export type LongTaskWaitNotice = LongTaskStopNotice;

export function longTaskWaitNotice(unit: string, change: LongTaskTreeChange): LongTaskWaitNotice | null {
  if (change.kind !== 'stage') return null;
  const snapshot = change.snapshot;
  if (snapshot.status !== 'needs-human') return null;
  const stage =
    change.stageId === undefined
      ? longTaskDeepestStage(snapshot.stages, (one) => one.state === 'waiting')
      : longTaskStageById(snapshot.stages, change.stageId);
  const intervention = stage?.intervention;
  if (intervention === undefined) return null;
  const gate = noticeGate(change, snapshot);
  if (gate === null) return null;
  const { session, target } = gate;
  const auto = stage?.wait !== undefined;
  const summary = auto
    ? '长任务：' + unit + ' 的「' + target + '」在等你处理（处理完自动继续）'
    : '长任务：' + unit + ' 的「' + target + '」在等你处理';
  let link: { readonly url: string; readonly label?: string | undefined } | undefined;
  for (const action of intervention.actions ?? []) {
    if (action.kind === 'open-url' && NOTICE_URL.test(action.url)) {
      link = action;
      break;
    }
  }
  const where =
    link === undefined
      ? ''
      : '去处理：' + link.url + '（' + (link.label ?? '处理入口') + '）。';
  const tail = auto
    ? '处理完不用回工作台操作，会自动继续；'
    : '处理完在界面上按「我已处理」（模块给了才有）；';
  const follow = auto ? '' : '如果模块也在自动复查，它会自己继续。';
  const text =
    '［长任务 · ' + unit + '］「' + target + '」停在「' + intervention.title + '」—— 要你处理才能继续。' +
    where +
    tail +
    follow +
    'workbench_long_tasks_list 看当前这几趟。';
  return { session, summary, message: noticeMessage(text, summary, LONG_TASK_WAIT_NOTICE_KIND) };
}

export type LongTaskWaitNotifier = (
  agents: AgentsLookup | undefined,
  unit: string,
  change: LongTaskTreeChange,
) => NoticeDelivery | null;

export function createLongTaskWaitNotifier(held?: HeldNotices | undefined): LongTaskWaitNotifier {
  const seen = new Set<string>();
  return (agents, unit, change) => {
    const notice = longTaskWaitNotice(unit, change);
    if (notice === null) return null;
    const waiting = longTaskStageById(change.snapshot.stages, change.stageId ?? '');
    const key =
      unit +
      ':' +
      change.snapshot.id +
      ':' +
      (change.stageId ?? '') +
      (waiting?.wait === undefined ? '' : ':' + String(waiting.waitSeq ?? 0));
    if (seen.has(key)) return null;
    seen.add(key);
    return deliverDebugNotice(agents, notice.session, notice.message, 'hold', held);
  };
}

export interface WaitNoticers {
  forUnit(unit: string): LongTaskWaitNotifier;
  clear(): void;
}

export function createWaitNoticers(held?: HeldNotices | undefined): WaitNoticers {
  const noticers = new Map<string, LongTaskWaitNotifier>();
  return {
    forUnit(unit: string): LongTaskWaitNotifier {
      let wait = noticers.get(unit);
      if (wait === undefined) {
        wait = createLongTaskWaitNotifier(held);
        noticers.set(unit, wait);
      }
      return wait;
    },
    clear(): void {
      noticers.clear();
    },
  };
}

export function notifyLongTaskTreeChange(
  agents: AgentsLookup | undefined,
  unit: string,
  change: LongTaskTreeChange,
  deps: { readonly noticers: WaitNoticers; readonly held?: HeldNotices | undefined },
): void {
  const stop = longTaskStopNotice(unit, change);
  if (stop !== null) deliverDebugNotice(agents, stop.session, stop.message, 'drop', deps.held);
  deps.noticers.forUnit(unit)(agents, unit, change);
}
