import {
  answerRouteOf,
  recheckRouteOf,
  runsRouteOf,
  seenRouteOf,
  stopRouteOf,
} from '@dsh-workbench/shared/host-internal/base';
import { param } from '@dsh-workbench/shared/host-internal/runtime';
import {
  answerLongTaskOf,
  answerRefusalOf,
  recheckLongTaskOf,
  recheckRefusalOf,
  seenLongTaskOf,
  seenRefusalOf,
  stopLongTaskOf,
  stopVerdictOf,
} from '@dsh-workbench/shared/host-internal/unit';
import type {
  LongTaskAnswerOutcome,
  LongTaskRecheckOutcome,
  LongTaskSeenOutcome,
  LongTaskTreeRuns,
  UnitMountResult,
} from '@dsh-workbench/shared/host-internal/unit';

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

function actionOf(resource: string, handle: (payload: unknown) => unknown, redact = false): RunsAction {
  return redact ? { resource, redact, handle } : { resource, handle };
}

function answerResponseOf(outcome: LongTaskAnswerOutcome): unknown {
  if (outcome.kind === 'answered') return { ok: true, answered: true };
  return answerRefusalOf(outcome);
}

function recheckResponseOf(outcome: LongTaskRecheckOutcome, intent: 'check' | 'confirm'): unknown {
  if (outcome.kind === 'confirmed') return { ok: true, resumed: true };
  if (outcome.kind === 'probed') return { ok: true, result: outcome.result };
  if (outcome.kind === 'rechecked') return { ok: true, result: 'unknown' };
  return recheckRefusalOf(outcome, intent);
}

function seenResponseOf(outcome: LongTaskSeenOutcome): unknown {
  if (outcome.kind === 'seen') return { ok: true, seen: true };
  return seenRefusalOf(outcome);
}

export function withRunsRoute(
  result: UnitMountResult,
  unit: string,
  runs: LongTaskTreeRuns,
): UnitMountResult {
  const stop: RunsAction = {
    resource: stopRouteOf(unit),
    handle(payload) {
      const verdict = stopVerdictOf(
        stopLongTaskOf({
          runs,
          unit,
          id: idOf(payload) ?? '',
          workspace: workspaceOf(payload),
        }),
        'user',
      );
      return verdict.ok ? { ok: true, stopped: verdict.stopped } : { ok: false, text: verdict.text };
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
