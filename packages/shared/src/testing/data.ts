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

export function createFailingDataReader(
  error: DataError,
  options: { readonly confirmFirstStep?: boolean } = {},
): DataReader {
  const failure: DataFailure = { ok: false, error };
  return {
    async read<T = unknown>(): Promise<DataResult<T>> {
      return failure;
    },
    async request<T = unknown>(): Promise<DataResult<T>> {
      return failure;
    },
    async requestMany<T = unknown>(_recipe: RequestRecipe, calls: RecipeCalls): Promise<RecipeResults<T>> {
      return filled(Object.keys(calls), failure) as RecipeResults<T>;
    },
    async submit<T = unknown>(): Promise<DataResult<T>> {
      return failure;
    },
    async plan(request: RequestPlan): Promise<PlanResults> {
      return allSame(request, error);
    },
    async submitPlan(request: RequestPlan, submitOptions: SubmitPlanOptions): Promise<PlanResults> {
      if (options.confirmFirstStep === true) {
        const first = request.steps[0];
        if (first !== undefined) await submitOptions.confirm(first, 0);
      }
      return allSame(request, error);
    },
  };
}

export function createNoopDataReader(): DataReader {
  return createFailingDataReader(NO_DATA.error, { confirmFirstStep: true });
}

export function createMarkerDataReader(marker: unknown): DataReader {
  const success = <T>(): DataResult<T> => ({ ok: true, data: marker as unknown as T });
  return {
    async read<T = unknown>(_request: DataRequest): Promise<DataResult<T>> {
      return success<T>();
    },
    async request<T = unknown>(_recipe: RequestRecipe): Promise<DataResult<T>> {
      return success<T>();
    },
    async requestMany<T = unknown>(_recipe: RequestRecipe, _calls: RecipeCalls): Promise<RecipeResults<T>> {
      return {};
    },
    async submit<T = unknown>(_recipe: RequestRecipe): Promise<DataResult<T>> {
      return success<T>();
    },
    async plan(): Promise<PlanResults> {
      return {};
    },
    submitPlan(request: RequestPlan, submitOptions: SubmitPlanOptions): Promise<PlanResults> {
      return confirmEachStep(request, submitOptions.confirm, () => marker);
    },
  };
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
  const answer = (call: RecipeCall): unknown =>
    typeof recipeReply === 'function' ? recipeReply(call, calls.length - 1) : recipeReply;
  const reader = {
    async read(request: DataRequest): Promise<unknown> {
      requests.push(request);
      return typeof reply === 'function' ? reply(request, requests.length - 1) : reply;
    },
    async request(recipe: RequestRecipe, overrides?: CallOverrides): Promise<unknown> {
      calls.push({ kind: 'request', recipe, overrides });
      return answer(calls[calls.length - 1] as RecipeCall);
    },
    async requestMany(recipe: RequestRecipe, plan: RecipeCalls): Promise<RecipeResults> {
      calls.push({ kind: 'many', recipe, calls: plan });
      const answered = answer(calls[calls.length - 1] as RecipeCall);
      return typeof answered === 'object' && answered !== null && !('ok' in answered)
        ? (answered as RecipeResults)
        : filled(Object.keys(plan), answered);
    },
    async submit(recipe: RequestRecipe, overrides?: CallOverrides): Promise<unknown> {
      calls.push({ kind: 'submit', recipe, overrides });
      return answer(calls[calls.length - 1] as RecipeCall);
    },
    async plan(request: RequestPlan): Promise<PlanResults> {
      return Object.fromEntries(request.steps.map((step) => [step.name, { ok: true, data: null }]));
    },
    submitPlan(request: RequestPlan, submitOptions: SubmitPlanOptions): Promise<PlanResults> {
      return confirmEachStep(request, submitOptions.confirm, () => null);
    },
  } as unknown as DataReader;
  return Object.assign(reader, { requests, calls });
}

export const fakeDataReader = createFakeDataReader;
