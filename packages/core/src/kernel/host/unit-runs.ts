import { answerRouteOf, longTaskStageById, param, recheckRouteOf, runsRouteOf, seenRouteOf, stopLongTaskOf, stopRouteOf } from '@dsh-workbench/shared/host';
import type {
  HumanWaitProbeResult,
  LongTaskStage,
  LongTaskStageWait,
  LongTaskTreeRuns,
  UnitMountResult,
} from '@dsh-workbench/shared/host';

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

function stringValuesOf(raw: unknown): Readonly<Record<string, string>> {
  if (typeof raw !== 'object' || raw === null) return {};
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') values[key] = value;
  }
  return values;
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

function recheckCapOf(wait: LongTaskStageWait): number {
  return Math.max(500, Math.min(5000, wait.timeoutMs - 250));
}

async function probeWithin(
  probe: HumanWaitProbeResult | Promise<HumanWaitProbeResult>,
  capMs: number,
): Promise<HumanWaitProbeResult | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), capMs);
    });
    return await Promise.race([Promise.resolve(probe), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function actionOf(resource: string, handle: (payload: unknown) => unknown, redact = false): RunsAction {
  return redact ? { resource, redact, handle } : { resource, handle };
}

function answerOf(unit: string, runs: LongTaskTreeRuns): RunsAction {
  const handle = (payload: unknown): unknown => {
      const got = waitingOf(runs, payload, '交回执');
      if ('text' in got) return { ok: false, text: got.text };
      const { id, stageId } = got;
      const stage = got.stage;
      if (stage.answerable !== true) return { ok: false, text: '这一步不能交回执，模块没有提供回执处理。' };
      const fields = stage.intervention?.fields ?? [];
      if (fields.length === 0) return { ok: false, text: '这一步没有回执表单。' };
      const values = stringValuesOf((payload as { readonly values?: unknown } | null)?.values);
      const missing = fields.filter(
        (field) => field.required === true && (values[field.key] ?? '').trim() === '',
      );
      if (missing.length > 0) {
        return { ok: false, text: '回执未提交，还差必填项：' + missing.map((field) => field.label).join('、') + '。' };
      }
      if (runs.answer(id, stageId, values) !== true) {
        return { ok: false, text: '回执未提交：这一步已经不在等待。' };
      }
      return { ok: true, answered: true };
  };
  return actionOf(answerRouteOf(unit), handle, true);
}

function waitingOf(
  runs: LongTaskTreeRuns,
  payload: unknown,
  action: string,
): { readonly id: string; readonly stageId: string; readonly stage: LongTaskStage } | { readonly text: string } {
  const id = idOf(payload);
  const stageId = stageIdOf(payload);
  if (id === null) return { text: '没有指明要' + action + '哪一趟，请重试。' };
  if (stageId === null) return { text: '没有指明要' + action + '哪一步，请重试。' };
  const snapshot = runs.snapshot(id);
  if (snapshot === null) return { text: '没有这条任务，列表可能已经变化。请重新打开面板。' };
  const stage = longTaskStageById(snapshot.stages, stageId);
  if (stage === null) return { text: '没有这一步，树可能已经变化。' };
  if (snapshot.status === 'stopping') return { text: '这条任务正在停止，等它结束后再试。' };
  if (snapshot.status === 'ok' || snapshot.status === 'stopped') {
    return { text: '这条任务已经结束，不能再' + action + '。' };
  }
  if (stage.state !== 'waiting') return { text: '这一步不在等待，不能再' + action + '。' };
  return { id, stageId, stage };
}

async function probeResultOf(
  probe: HumanWaitProbeResult | Promise<HumanWaitProbeResult>,
  capMs: number,
): Promise<{ readonly ok: true; readonly result: HumanWaitProbeResult } | { readonly ok: false; readonly text: string }> {
  try {
    const result = await probeWithin(probe, capMs);
    return { ok: true, result: result ?? 'checking' };
  } catch {
    return { ok: false, text: '复查失败，稍后再试。' };
  }
}

function checkOf(
  runs: LongTaskTreeRuns,
  id: string,
  stageId: string,
  stage: LongTaskStage,
): unknown {
  const wait = stage.wait;
  if (wait !== undefined) {
    let probe: HumanWaitProbeResult | Promise<HumanWaitProbeResult> | null;
    try {
      probe = runs.probe?.(id, stageId) ?? null;
    } catch {
      return { ok: false, text: '复查失败，稍后再试。' };
    }
    if (probe === null) return { ok: false, text: '这一步已经不在等待，复查没有发出去。' };
    return probeResultOf(probe, recheckCapOf(wait));
  }
  if (stage.resumable !== true) return { ok: false, text: '这一步没有复查入口，模块没有提供复查处理。' };
  return runs.recheck(id, stageId)
    ? { ok: true, result: 'unknown' }
    : { ok: false, text: '这一步已经不在等待，复查没有发出去。' };
}

function confirmOf(
  runs: LongTaskTreeRuns,
  id: string,
  stageId: string,
  stage: LongTaskStage,
): unknown {
  const wait = stage.wait;
  if (wait === undefined) {
    return { ok: false, text: '这一步不能按「我已处理」，只能复查。' };
  }
  if ((stage.intervention?.fields ?? []).length > 0) {
    return { ok: false, text: '这一步要先交回执才能继续，不能按「我已处理」。' };
  }
  if (runs.confirm === undefined) return { ok: false, text: '这一步不能按「我已处理」。' };
  return runs.confirm(id, stageId)
    ? { ok: true, resumed: true }
    : { ok: false, text: '这一步已经不在等待，「我已处理」没有发出去。' };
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

  const seen: RunsAction = {
    resource: seenRouteOf(unit),
    handle(payload) {
      const id = idOf(payload);
      if (id === null) return { ok: false, text: '没有指明要标记哪一趟，请重试。' };
      if (runs.snapshot(id) === null) return { ok: false, text: '没有这条任务，列表可能已经变化。请重新打开面板。' };
      return runs.seen(id)
        ? { ok: true, seen: true }
        : { ok: false, text: '这条任务还在运行，结束后才能标记为已查看。' };
    },
  };

  const recheck = actionOf(recheckRouteOf(unit), async (payload) => {
    const intent = intentOf(payload);
    const got = waitingOf(runs, payload, intent === 'confirm' ? '按「我已处理」' : '复查');
    if ('text' in got) return { ok: false, text: got.text };
    const { id, stageId, stage } = got;
    return intent === 'confirm' ? confirmOf(runs, id, stageId, stage) : checkOf(runs, id, stageId, stage);
  });

  const answer = answerOf(unit, runs);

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
