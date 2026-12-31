import type {
  LongTaskAnswerOutcome,
  LongTaskRecheckOutcome,
  LongTaskSeenOutcome,
} from './long-task-actions.js';
import { longTaskStatusWord, type LongTaskStopOutcome, type LongTaskStopReader, type LongTaskStopVerdict } from './long-task-stop.js';

export interface LongTaskRefusal {
  readonly ok: false;
  readonly text: string;
}

type SharedFailureKind = 'not-found' | 'missing-stage' | 'stopping';

const SHARED_FAILURE_TEXT: Readonly<Record<SharedFailureKind, string>> = {
  'not-found': '没有这条任务，列表可能已经变化。请重新打开面板。',
  'missing-stage': '没有这一步，树可能已经变化。',
  stopping: '这条任务正在停止，等它结束后再试。',
};

function isSharedFailure(kind: string): kind is SharedFailureKind {
  return kind === 'not-found' || kind === 'missing-stage' || kind === 'stopping';
}

function refusalOf(text: string): LongTaskRefusal {
  return { ok: false, text };
}

type AnswerFailureKind = Exclude<LongTaskAnswerOutcome['kind'], 'answered' | 'missing-fields' | SharedFailureKind>;

const ANSWER_FAILURE_TEXT: Readonly<Record<AnswerFailureKind, string>> = {
  'missing-id': '没有指明要交回执哪一趟，请重试。',
  'missing-stage-id': '没有指明要交回执哪一步，请重试。',
  settled: '这条任务已经结束，不能再交回执。',
  'not-waiting': '这一步不在等待，不能再交回执。',
  'not-answerable': '这一步不能交回执，模块没有提供回执处理。',
  'no-fields': '这一步没有回执表单。',
  'not-answered': '回执未提交：这一步已经不在等待。',
};

function missingFieldsTextOf(outcome: Extract<LongTaskAnswerOutcome, { readonly kind: 'missing-fields' }>): string {
  return '回执未提交，还差必填项：' + outcome.fields.map((field) => field.label).join('、') + '。';
}

type RecheckActionKind = 'missing-id' | 'missing-stage-id' | 'settled' | 'not-waiting';

type RecheckFailureKind = Exclude<
  LongTaskRecheckOutcome['kind'],
  'confirmed' | 'probed' | 'rechecked' | SharedFailureKind | RecheckActionKind
>;

const RECHECK_ACTION_TEXT: Readonly<Record<RecheckActionKind, (action: string) => string>> = {
  'missing-id': (action) => '没有指明要' + action + '哪一趟，请重试。',
  'missing-stage-id': (action) => '没有指明要' + action + '哪一步，请重试。',
  settled: (action) => '这条任务已经结束，不能再' + action + '。',
  'not-waiting': (action) => '这一步不在等待，不能再' + action + '。',
};

const RECHECK_FAILURE_TEXT: Readonly<Record<RecheckFailureKind, string>> = {
  'probe-missing': '这一步已经不在等待，复查没有发出去。',
  'probe-failed': '复查失败，稍后再试。',
  'not-resumable': '这一步没有复查入口，模块没有提供复查处理。',
  'not-rechecked': '这一步已经不在等待，复查没有发出去。',
  'not-confirmable-no-wait': '这一步不能按「我已处理」，只能复查。',
  'not-confirmable-fields': '这一步要先交回执才能继续，不能按「我已处理」。',
  'not-confirmable-handler': '这一步不能按「我已处理」。',
  'not-confirmed': '这一步已经不在等待，「我已处理」没有发出去。',
};

type SeenRefusalKind = Exclude<LongTaskSeenOutcome['kind'], 'seen' | SharedFailureKind>;

const SEEN_FAILURE_TEXT: Readonly<Record<SeenRefusalKind, string>> = {
  'missing-id': '没有指明要标记哪一趟，请重试。',
  'not-settled': '这条任务还在运行，结束后才能标记为已查看。',
};

function isRecheckActionKind(kind: string): kind is RecheckActionKind {
  return (
    kind === 'missing-id' || kind === 'missing-stage-id' || kind === 'settled' || kind === 'not-waiting'
  );
}

export function answerRefusalOf(
  outcome: Exclude<LongTaskAnswerOutcome, { readonly kind: 'answered' }>,
): LongTaskRefusal {
  if (outcome.kind === 'missing-fields') return refusalOf(missingFieldsTextOf(outcome));
  if (isSharedFailure(outcome.kind)) return refusalOf(SHARED_FAILURE_TEXT[outcome.kind]);
  return refusalOf(ANSWER_FAILURE_TEXT[outcome.kind]);
}

export function recheckRefusalOf(
  outcome: Exclude<
    LongTaskRecheckOutcome,
    { readonly kind: 'confirmed' } | { readonly kind: 'probed' } | { readonly kind: 'rechecked' }
  >,
  intent: 'check' | 'confirm',
): LongTaskRefusal {
  if (isSharedFailure(outcome.kind)) return refusalOf(SHARED_FAILURE_TEXT[outcome.kind]);
  const kind = outcome.kind;
  const action = intent === 'confirm' ? '按「我已处理」' : '复查';
  if (isRecheckActionKind(kind)) return refusalOf(RECHECK_ACTION_TEXT[kind](action));
  return refusalOf(RECHECK_FAILURE_TEXT[kind]);
}

export function seenRefusalOf(
  outcome: Exclude<LongTaskSeenOutcome, { readonly kind: 'seen' }>,
): LongTaskRefusal {
  if (isSharedFailure(outcome.kind)) return refusalOf(SHARED_FAILURE_TEXT[outcome.kind]);
  return refusalOf(SEEN_FAILURE_TEXT[outcome.kind]);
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
