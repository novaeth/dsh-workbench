import { answerRouteOf, longTaskStageById, param, recheckRouteOf, runsRouteOf, seenRouteOf, stopRouteOf } from '@dsh-workbench/shared/host';
import type { LongTaskStage, LongTaskTreeRuns, UnitMountResult } from '@dsh-workbench/shared/host';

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

function actionOf(resource: string, handle: (payload: unknown) => unknown, redact = false): RunsAction {
  return redact ? { resource, redact, handle } : { resource, handle };
}

function answerOf(unit: string, runs: LongTaskTreeRuns): RunsAction {
  const handle = (payload: unknown): unknown => {
      const got = waitingOf(runs, payload, '交回执');
      if ('text' in got) return { ok: false, text: got.text };
      const { id, stageId } = got;
      const stage = got.stage;
      if (stage.answerable !== true) return { ok: false, text: '这一步交不了回执，模块没有提供回执处理。' };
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
  if (snapshot === null) return { text: '没有这一趟，列表可能已经变化。请重新打开面板。' };
  const stage = longTaskStageById(snapshot.stages, stageId);
  if (stage === null) return { text: '没有这一步，树可能已经变化。' };
  if (stage.state !== 'waiting') return { text: '这一步不在等待，' + action + '不了。' };
  return { id, stageId, stage };
}

export function withRunsRoute(
  result: UnitMountResult,
  unit: string,
  runs: LongTaskTreeRuns,
): UnitMountResult {
  const stop: RunsAction = {
    resource: stopRouteOf(unit),
    handle(payload) {
      const id = idOf(payload);
      if (id === null) return { ok: false, text: '没有指明要停哪一趟，请重试。' };
      const snapshot = runs.snapshot(id);
      if (snapshot === null) return { ok: false, text: '没有这一趟，列表可能已经变化。请重新打开面板。' };
      if (snapshot.status === 'stopping') return { ok: false, text: '已经在停，等模块收尾。' };
      return runs.stop(id)
        ? { ok: true, stopped: true }
        : { ok: false, text: '这一趟已经结束，停不了。' };
    },
  };

  const seen: RunsAction = {
    resource: seenRouteOf(unit),
    handle(payload) {
      const id = idOf(payload);
      if (id === null) return { ok: false, text: '没有指明要标记哪一趟，请重试。' };
      if (runs.snapshot(id) === null) return { ok: false, text: '没有这一趟，列表可能已经变化。请重新打开面板。' };
      return runs.seen(id)
        ? { ok: true, seen: true }
        : { ok: false, text: '这一趟还在运行，结束后才能标记为已查看。' };
    },
  };

  const recheck = actionOf(recheckRouteOf(unit), (payload) => {
    const got = waitingOf(runs, payload, '重查');
    if ('text' in got) return { ok: false, text: got.text };
    const { id, stageId, stage } = got;
    if (stage.resumable !== true) return { ok: false, text: '这一步没有重查入口，模块没有提供重查处理。' };
    return runs.recheck(id, stageId)
      ? { ok: true, rechecked: true }
      : { ok: false, text: '这一步已经不在等待，重查没有发出去。' };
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
