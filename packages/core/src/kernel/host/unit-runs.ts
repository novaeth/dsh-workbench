import {
  answerLongTaskOf,
  answerRouteOf,
  param,
  recheckLongTaskOf,
  recheckRouteOf,
  runsRouteOf,
  seenLongTaskOf,
  seenRouteOf,
  stopLongTaskOf,
  stopRouteOf,
} from '@dsh-workbench/shared/host-internal';
import type {
  LongTaskAnswerOutcome,
  LongTaskRecheckOutcome,
  LongTaskSeenOutcome,
  LongTaskTreeRuns,
  UnitMountResult,
} from '@dsh-workbench/shared/host-internal';

interface RunsAction {
  readonly resource: string;
  readonly redact?: boolean | undefined;
  handle(payload: unknown): unknown;
}

function idOf(payload: unknown): string | null {
  const id = (payload as { readonly id?: unknown } | null)?.id;
  return typeof id === 'string' && id.trim() !== '' ? id : null;
}

function stageIdOf(payload: unknown): string | null {
  const id = (payload as { readonly stageId?: unknown } | null)?.stageId;
  return typeof id === 'string' && id.trim() !== '' ? id : null;
}

function intentOf(payload: unknown): 'check' | 'confirm' {
  const intent = (payload as { readonly intent?: unknown } | null)?.intent;
  return intent === 'confirm' ? 'confirm' : 'check';
}

function workspaceOf(payload: unknown): string {
  const workspace = (payload as { readonly workspace?: unknown } | null)?.workspace;
  return typeof workspace === 'string' ? workspace : '';
}

const NOT_STOPPABLE = '这条长任务无法停止：模块没有接中断信号，只能等它运行结束。';

function actionOf(resource: string, handle: (payload: unknown) => unknown, redact = false): RunsAction {
  return redact ? { resource, redact, handle } : { resource, handle };
}

type SharedFailureKind = 'not-found' | 'missing-stage' | 'stopping';

const SHARED_FAILURE_TEXT: Readonly<Record<SharedFailureKind, string>> = {
  'not-found': '没有这条任务，列表可能已经变化。请重新打开面板。',
  'missing-stage': '没有这一步，树可能已经变化。',
  stopping: '这条任务正在停止，等它结束后再试。',
};

function isSharedFailure(outcome: {
  readonly kind: string;
}): outcome is { readonly kind: SharedFailureKind } {
  return outcome.kind === 'not-found' || outcome.kind === 'missing-stage' || outcome.kind === 'stopping';
}

function refusalOf(text: string): unknown {
  return { ok: false, text };
}

type AnswerFailureKind = Exclude<
  LongTaskAnswerOutcome['kind'],
  'answered' | 'missing-fields' | SharedFailureKind
>;

const ANSWER_FAILURE_TEXT: Readonly<Record<AnswerFailureKind, string>> = {
  'missing-id': '没有指明要交回执哪一趟，请重试。',
  'missing-stage-id': '没有指明要交回执哪一步，请重试。',
  settled: '这条任务已经结束，不能再交回执。',
  'not-waiting': '这一步不在等待，不能再交回执。',
  'not-answerable': '这一步不能交回执，模块没有提供回执处理。',
  'no-fields': '这一步没有回执表单。',
  'not-answered': '回执未提交：这一步已经不在等待。',
};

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

type SeenFailureKind = Exclude<LongTaskSeenOutcome['kind'], 'seen' | SharedFailureKind>;

const SEEN_FAILURE_TEXT: Readonly<Record<SeenFailureKind, string>> = {
  'missing-id': '没有指明要标记哪一趟，请重试。',
  'not-settled': '这条任务还在运行，结束后才能标记为已查看。',
};

function isRecheckActionKind(kind: string): kind is RecheckActionKind {
  return (
    kind === 'missing-id' || kind === 'missing-stage-id' || kind === 'settled' || kind === 'not-waiting'
  );
}

function answerResponseOf(outcome: LongTaskAnswerOutcome): unknown {
  if (outcome.kind === 'answered') return { ok: true, answered: true };
  if (outcome.kind === 'missing-fields') {
    return {
      ok: false,
      text: '回执未提交，还差必填项：' + outcome.fields.map((field) => field.label).join('、') + '。',
    };
  }
  if (isSharedFailure(outcome)) return refusalOf(SHARED_FAILURE_TEXT[outcome.kind]);
  return refusalOf(ANSWER_FAILURE_TEXT[outcome.kind]);
}

function recheckResponseOf(outcome: LongTaskRecheckOutcome, intent: 'check' | 'confirm'): unknown {
  if (outcome.kind === 'confirmed') return { ok: true, resumed: true };
  if (outcome.kind === 'probed') return { ok: true, result: outcome.result };
  if (outcome.kind === 'rechecked') return { ok: true, result: 'unknown' };
  if (isSharedFailure(outcome)) return refusalOf(SHARED_FAILURE_TEXT[outcome.kind]);
  const kind = outcome.kind;
  const action = intent === 'confirm' ? '按「我已处理」' : '复查';
  if (isRecheckActionKind(kind)) return refusalOf(RECHECK_ACTION_TEXT[kind](action));
  return refusalOf(RECHECK_FAILURE_TEXT[kind]);
}

function seenResponseOf(outcome: LongTaskSeenOutcome): unknown {
  if (outcome.kind === 'seen') return { ok: true, seen: true };
  if (isSharedFailure(outcome)) return refusalOf(SHARED_FAILURE_TEXT[outcome.kind]);
  return refusalOf(SEEN_FAILURE_TEXT[outcome.kind]);
}

export function withRunsRoute(
  result: UnitMountResult,
  unit: string,
  runs: LongTaskTreeRuns,
): UnitMountResult {
  const stop: RunsAction = {
    resource: stopRouteOf(unit),
    handle(payload) {
      const outcome = stopLongTaskOf({
        runs,
        unit,
        id: idOf(payload) ?? '',
        workspace: workspaceOf(payload),
      });
      if (outcome.kind === 'stopped') return { ok: true, stopped: true };
      if (outcome.kind === 'missing-id') return { ok: false, text: '没有指明要停哪一趟，请重试。' };
      if (outcome.kind === 'not-found') {
        return { ok: false, text: '没有这条任务，列表可能已经变化。请重新打开面板。' };
      }
      if (outcome.kind === 'already-stopping') {
        return { ok: false, text: '这条任务正在停止，等它结束后再试。' };
      }
      if (outcome.kind === 'not-running') return { ok: false, text: '这条任务已经结束，不能再停。' };
      if (outcome.kind === 'not-stoppable') return { ok: false, text: NOT_STOPPABLE };
      return {
        ok: false,
        text: '这条长任务不在当前工作区（位于 ' + outcome.workspace + '），未执行停止。',
      };
    },
  };

  const seen = actionOf(seenRouteOf(unit), (payload) =>
    seenResponseOf(seenLongTaskOf({ runs, id: idOf(payload) ?? '' })),
  );

  const recheck = actionOf(recheckRouteOf(unit), async (payload) => {
    const intent = intentOf(payload);
    const outcome = await recheckLongTaskOf({
      runs,
      id: idOf(payload) ?? '',
      stageId: stageIdOf(payload) ?? '',
      intent,
    });
    return recheckResponseOf(outcome, intent);
  });

  const answer = actionOf(
    answerRouteOf(unit),
    (payload) =>
      answerResponseOf(
        answerLongTaskOf({
          runs,
          id: idOf(payload) ?? '',
          stageId: stageIdOf(payload) ?? '',
          values: (payload as { readonly values?: unknown } | null)?.values,
        }),
      ),
    true,
  );

  return {
    ...result,
    routes: {
      ...result.routes,
      [runsRouteOf(unit)]: (search: URLSearchParams) => {
        const path = (param(search, 'path') ?? '').trim();
        return { ok: true, runs: path === '' ? [] : runs.current(path) };
      },
    },
    actions: [...(result.actions ?? []), stop, seen, recheck, answer],
  };
}
