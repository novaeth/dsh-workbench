import type { DataError, PlanResults, PlanStepResult, RequestPlan } from '../../contract/readers/data.js';
import { pageErrorOf, readPageAnswer } from './page-answer.js';
import { PAGE_CODE, PAGE_FIELD } from './page-probe-protocol.js';
import { isRecord } from '../../contract/guards.js';

function stepError(one: Record<string, unknown>, loginUrl: string | undefined): DataError {
  const answer = readPageAnswer(one, { defaultPageCode: PAGE_CODE.shape });
  const rawMessage = one[PAGE_FIELD.message];
  const error = pageErrorOf(answer, {
    ...(loginUrl === undefined ? {} : { loginUrl }),
    defaultMessage: typeof rawMessage === 'string' ? rawMessage : '这一步没读成',
  });
  const rawCode = one[PAGE_FIELD.code];
  return typeof rawCode === 'string' && rawCode === '' ? { ...error, pageCode: '' } : error;
}

function elapsedOf(one: Record<string, unknown>): { readonly elapsedMs?: number } {
  const rawElapsed = one[PAGE_FIELD.elapsedMs];
  return typeof rawElapsed === 'number' ? { elapsedMs: rawElapsed } : {};
}

export function planResultsOf(
  value: unknown,
  names: readonly string[] = [],
  options: { readonly loginUrl?: string | undefined } = {},
): PlanResults {
  const raw = (value ?? {}) as Record<string, unknown>;
  const out: Record<string, PlanStepResult<unknown>> = Object.create(null) as Record<string, PlanStepResult<unknown>>;
  if (raw[PAGE_FIELD.ok] === false) {
    const one = stepError(raw, options.loginUrl);
    for (const name of names) out[name] = { ok: false, error: one, ...elapsedOf(raw) };
    return out;
  }
  const steps = (raw[PAGE_FIELD.steps] ?? {}) as Record<string, Record<string, unknown>>;
  for (const [name, one] of Object.entries(steps)) {
    out[name] =
      one[PAGE_FIELD.ok] === true
        ? {
            ok: true,
            data: one[PAGE_FIELD.value],
            ...elapsedOf(one),
          }
        : { ok: false, error: stepError(one, options.loginUrl), ...elapsedOf(one) };
  }
  for (const name of names) {
    if (Object.hasOwn(out, name)) continue;
    out[name] = {
      ok: false,
      error: { code: 'skipped', message: '前面某一步没成，这一步没跑', pageCode: 'skipped' },
    };
  }
  return out;
}

export function allSame(plan: RequestPlan, error: DataError): PlanResults {
  return Object.fromEntries(namedSteps(plan).map((one) => [one, { ok: false as const, error }]));
}

function namedSteps(plan: RequestPlan): readonly string[] {
  const steps = Array.isArray(plan?.steps) ? plan.steps : [];
  return steps
    .map((one) => (isRecord(one) && typeof one['name'] === 'string' ? one['name'] : ''))
    .filter((name) => name !== '');
}
