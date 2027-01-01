import { messageOf } from '../contract/guards.js';
import { allSame } from '../host/data/plan-results.js';
import type {
  CallOverrides,
  DataError,
  DataFailure,
  DataReader,
  DataRequest,
  DataResult,
  PlanResults,
  RecipeCalls,
  RecipeResults,
  RequestPlan,
  PlanStep,
  RequestRecipe,
  SubmitPlanOptions,
} from '../contract/readers/data.js';

export interface RecipeCall {
  readonly kind: 'request' | 'submit' | 'many';
  readonly recipe: RequestRecipe;
  readonly overrides?: CallOverrides | undefined;
  readonly calls?: RecipeCalls | undefined;
}

const NO_DATA: DataFailure = {
  ok: false,
  error: { code: 'invalid-request', message: '测试没有注入 DataReader' },
};

function filled(names: readonly string[], value: unknown): RecipeResults {
  const out: Record<string, unknown> = {};
  for (const name of names) out[name] = value;
  return out as RecipeResults;
}

export async function confirmEachStep(
  request: RequestPlan,
  confirm: SubmitPlanOptions['confirm'],
  valueOf: (step: PlanStep) => unknown,
): Promise<PlanResults> {
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  let stopped = false;
  for (const [index, step] of request.steps.entries()) {
    if (Object.hasOwn(out, step.name)) continue;
    if (stopped) {
      out[step.name] = { ok: false, error: { code: 'skipped', message: '前面没有完成，没有写', pageCode: 'skipped' } };
      continue;
    }
    if (!(await confirm(step, index))) {
      out[step.name] = { ok: false, error: { code: 'skipped', message: '没有确认，没有写', pageCode: 'declined' } };
      stopped = true;
      continue;
    }
    try {
      out[step.name] = { ok: true, data: valueOf(step) };
    } catch (error) {
      out[step.name] = {
        ok: false,
        error: { code: 'invalid-request', message: messageOf(error) },
      };
      stopped = true;
    }
  }
  return out as PlanResults;
}

interface ReaderBehaviour {
  read<T = unknown>(request: DataRequest, index: number): Promise<DataResult<T>>;
  request<T = unknown>(recipe: RequestRecipe, overrides: CallOverrides | undefined, index: number): Promise<DataResult<T>>;
  requestMany<T = unknown>(recipe: RequestRecipe, calls: RecipeCalls, index: number): Promise<RecipeResults<T>>;
  submit<T = unknown>(recipe: RequestRecipe, overrides: CallOverrides | undefined, index: number): Promise<DataResult<T>>;
  plan(request: RequestPlan, index: number): Promise<PlanResults>;
  submitPlan(request: RequestPlan, options: SubmitPlanOptions): Promise<PlanResults>;
}

function readerOf(behaviour: ReaderBehaviour): DataReader {
  let count = 0;
  const next = (): number => {
    count += 1;
    return count - 1;
  };
  return {
    read: <T = unknown>(request: DataRequest) => behaviour.read<T>(request, next()),
    request: <T = unknown>(recipe: RequestRecipe, overrides?: CallOverrides) =>
      behaviour.request<T>(recipe, overrides, next()),
    requestMany: <T = unknown>(recipe: RequestRecipe, calls: RecipeCalls) =>
      behaviour.requestMany<T>(recipe, calls, next()),
    submit: <T = unknown>(recipe: RequestRecipe, overrides?: CallOverrides) =>
      behaviour.submit<T>(recipe, overrides, next()),
    plan: (request: RequestPlan) => behaviour.plan(request, next()),
    submitPlan: (request: RequestPlan, options: SubmitPlanOptions) => behaviour.submitPlan(request, options),
  };
}

function failingReaderBehaviour(error: DataError, confirmFirstStep: boolean): ReaderBehaviour {
  const failure: DataFailure = { ok: false, error };
  const failed = async <T>(): Promise<DataResult<T>> => failure;
  return {
    read: failed,
    request: failed,
    requestMany: async <T>(_recipe: RequestRecipe, calls: RecipeCalls) =>
      filled(Object.keys(calls), failure) as RecipeResults<T>,
    submit: failed,
    plan: async (request: RequestPlan) => allSame(request, error),
    submitPlan: async (request: RequestPlan, submitOptions: SubmitPlanOptions) => {
      if (confirmFirstStep) {
        const first = request.steps[0];
        if (first !== undefined) await submitOptions.confirm(first, 0);
      }
      return allSame(request, error);
    },
  };
}

export function createFailingDataReader(
  error: DataError,
  options: { readonly confirmFirstStep?: boolean } = {},
): DataReader {
  return readerOf(failingReaderBehaviour(error, options.confirmFirstStep === true));
}

export function createNoopDataReader(): DataReader {
  return createFailingDataReader(NO_DATA.error, { confirmFirstStep: true });
}

export function createMarkerDataReader(marker: unknown): DataReader {
  const success = <T>(): DataResult<T> => ({ ok: true, data: marker as unknown as T });
  return readerOf({
    read: async () => success(),
    request: async () => success(),
    requestMany: async () => ({}),
    submit: async () => success(),
    plan: async () => ({}),
    submitPlan: (request, submitOptions) => confirmEachStep(request, submitOptions.confirm, () => marker),
  });
}

export function createFakeDataReader(
  reply: unknown | ((request: DataRequest, index: number) => unknown) = { ok: true, data: null },
  recipeReply: unknown | ((call: RecipeCall, index: number) => unknown) = { ok: true, data: null },
): DataReader & {
  readonly requests: readonly DataRequest[];
  readonly calls: readonly RecipeCall[];
} {
  const requests: DataRequest[] = [];
  const calls: RecipeCall[] = [];
  const answerOf = (call: RecipeCall, index: number): unknown =>
    typeof recipeReply === 'function' ? recipeReply(call, index) : recipeReply;
  const record = (kind: RecipeCall['kind'], recipe: RequestRecipe, record_?: Partial<RecipeCall>): RecipeCall => {
    const call: RecipeCall = { kind, recipe, ...record_ };
    calls.push(call);
    return call;
  };
  const reader = readerOf({
    read: async <T = unknown>(request: DataRequest, index: number): Promise<DataResult<T>> => {
      requests.push(request);
      return (typeof reply === 'function' ? reply(request, index) : reply) as DataResult<T>;
    },
    request: async <T = unknown>(recipe: RequestRecipe, overrides: CallOverrides | undefined, index: number) =>
      answerOf(record('request', recipe, { overrides }), index) as DataResult<T>,
    requestMany: async <T = unknown>(recipe: RequestRecipe, plan: RecipeCalls, index: number) => {
      const answered = answerOf(record('many', recipe, { calls: plan }), index);
      return (typeof answered === 'object' && answered !== null && !('ok' in answered)
        ? answered
        : filled(Object.keys(plan), answered)) as RecipeResults<T>;
    },
    submit: async <T = unknown>(recipe: RequestRecipe, overrides: CallOverrides | undefined, index: number) =>
      answerOf(record('submit', recipe, { overrides }), index) as DataResult<T>,
    plan: async (request) => Object.fromEntries(request.steps.map((step) => [step.name, { ok: true, data: null }])),
    submitPlan: (request, submitOptions) => confirmEachStep(request, submitOptions.confirm, () => null),
  }) as unknown as DataReader & { requests: DataRequest[]; calls: RecipeCall[] };
  return Object.assign(reader, { requests, calls });
}

export const fakeDataReader = createFakeDataReader;
