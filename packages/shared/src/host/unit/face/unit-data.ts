import { isRecord } from '../../../contract/guards.js';
import { canonicalOriginOf, originOfUrl } from '../../../contract/unit/site-origin.js';
import {
  DATA_READER_MISSING_MESSAGE,
  type CallOverrides,
  type DataCallOptions,
  type DataFailure,
  type DataReader,
  type DataResult,
  type DataRequest,
  type PlanResults,
  type RecipeCalls,
  type RecipeResults,
  type RequestPlan,
  type RequestRecipe,
  type SubmitPlanOptions,
} from '../../../contract/readers/data.js';
import { allSame } from '../../data/plan-results.js';
import { resolvePlanOf, resolveRecipeOf, type SiteProblem, type UnitSites } from '../../data/site.js';

export interface UnitDataReader extends DataReader {
  request<T = unknown>(
    recipe: RequestRecipe,
    overrides?: CallOverrides,
    options?: DataCallOptions,
  ): Promise<DataResult<T>>;
  requestMany<T = unknown>(
    recipe: RequestRecipe,
    calls: RecipeCalls,
    options?: DataCallOptions,
  ): Promise<RecipeResults<T>>;
  submit<T = unknown>(
    recipe: RequestRecipe,
    overrides?: CallOverrides,
    options?: DataCallOptions,
  ): Promise<DataResult<T>>;
  submitPlan(plan: RequestPlan, options: SubmitPlanOptions): Promise<PlanResults>;
}

type RecipeMethod = 'request' | 'requestMany' | 'submit' | 'submitPlan';
type RecipeSource = Partial<Pick<UnitDataReader, RecipeMethod>>;

function denied(origin: string, write = false): DataFailure {
  return {
    ok: false,
    error: {
      code: 'invalid-request',
      message: write
        ? `这个模块没声明写 ${origin}：在清单 host.origins 里加上它`
        : `这个模块没声明读 ${origin}：在清单 host.origins 里加上它`,
      pageCode: 'origin-not-declared',
    },
  };
}

function unreadable(origin: string): DataFailure {
  return {
    ok: false,
    error: {
      code: 'invalid-request',
      message: `无法读取 ${origin}：地址无法解析（需包含 http 或 https）。`,
      pageCode: 'origin-invalid',
    },
  };
}

function unresolved(problem: SiteProblem): DataFailure {
  return {
    ok: false,
    error: { code: problem.code, message: problem.message, pageCode: problem.pageCode },
  };
}

function failuresOf<T = unknown>(calls: RecipeCalls, error: DataFailure['error']): RecipeResults<T> {
  const names = isRecord(calls) ? Object.keys(calls) : [];
  return Object.fromEntries(names.map((name) => [name, { ok: false as const, error }])) as RecipeResults<T>;
}

function planDenied(plan: RequestPlan, origin: string, write = false): PlanResults {
  const error = originOfUrl(origin) === undefined ? unreadable(origin).error : denied(origin, write).error;
  return allSame(plan, error);
}

function recipeErrorOf(kind: RecipeMethod): DataFailure {
  return {
    ok: false,
    error: { code: 'invalid-request', message: `当前适配器只提供 DataReader.read / plan，没有 ${kind} 通道` },
  };
}

function recipeSourceOf(data: DataReader): RecipeSource {
  return data as RecipeSource;
}

function recipeCompleteOf(source: RecipeSource): boolean {
  return (
    typeof source.request === 'function' &&
    typeof source.requestMany === 'function' &&
    typeof source.submit === 'function' &&
    typeof source.submitPlan === 'function'
  );
}

function nullProtoPlanOf(plan: RequestPlan, error: DataFailure['error']): PlanResults {
  const out = Object.create(null) as Record<string, { ok: false; error: DataFailure['error'] }>;
  for (const step of Array.isArray(plan?.steps) ? plan.steps : []) {
    if (typeof step?.name === 'string') out[step.name] = { ok: false, error };
  }
  return out as PlanResults;
}

export function missingDataReaderOf(message = DATA_READER_MISSING_MESSAGE): UnitDataReader {
  const error = { code: 'invalid-request' as const, message };
  const failed = async (): Promise<DataFailure> => ({ ok: false, error });
  return {
    read: failed,
    request: failed,
    requestMany: async <T = unknown>(_recipe: RequestRecipe, calls: RecipeCalls) =>
      failuresOf<T>(calls, error),
    submit: failed,
    plan: async (plan: RequestPlan) => nullProtoPlanOf(plan, error),
    submitPlan: async (plan: RequestPlan) => nullProtoPlanOf(plan, error),
  };
}

export function scopedDataReader(
  data: DataReader,
  origins: readonly string[] | undefined,
  sites?: UnitSites,
): UnitDataReader {
  const source = recipeSourceOf(data);
  if (origins === undefined && sites === undefined && recipeCompleteOf(source)) {
    return data as UnitDataReader;
  }
  const originOf = originOfUrl;
  const siteOrigins =
    sites === undefined
      ? []
      : Object.values(sites).flatMap((site) =>
          typeof site?.origin === 'string' && site.origin.trim() !== '' ? [site.origin] : [],
        );
  const declared = origins === undefined ? (siteOrigins.length === 0 ? undefined : siteOrigins) : origins;
  const allowed =
    declared === undefined
      ? undefined
      : new Set(declared.map(canonicalOriginOf).filter((one): one is string => one !== undefined));
  const allows = (value: string): boolean => {
    const origin = originOf(value);
    return origin !== undefined && (allowed === undefined || allowed.has(origin));
  };
  const denyOf = (value: string, write = false): DataFailure =>
    originOf(value) === undefined ? unreadable(value) : denied(value, write);
  const checkedRecipeOf = (
    recipe: RequestRecipe,
    write = false,
  ): { readonly recipe: RequestRecipe } | { readonly failure: DataFailure } => {
    const resolved = resolveRecipeOf(recipe, sites);
    if (!resolved.ok) return { failure: unresolved(resolved.problem) };
    if (!allows(resolved.value.origin)) return { failure: denyOf(resolved.value.origin, write) };
    return { recipe: resolved.value };
  };
  const planInputOf = (
    plan: RequestPlan,
    write: boolean,
  ): { readonly plan: RequestPlan } | { readonly failure: PlanResults } => {
    if (typeof plan !== 'object' || plan === null || !Array.isArray(plan.steps)) {
      return { failure: allSame(plan, { code: 'invalid-request', message: '计划要是对象且带 steps' }) };
    }
    const resolved = resolvePlanOf(plan, sites);
    if (!resolved.ok) return { failure: allSame(plan, unresolved(resolved.problem).error) };
    if (!allows(resolved.value.origin)) return { failure: planDenied(plan, resolved.value.origin, write) };
    return { plan: resolved.value };
  };
  const recipeCallOf =
    (kind: 'request' | 'submit') =>
    <T = unknown>(recipe: RequestRecipe, overrides?: CallOverrides, options?: DataCallOptions): Promise<DataResult<T>> => {
      const checked = checkedRecipeOf(recipe, kind === 'submit');
      if ('failure' in checked) return Promise.resolve(checked.failure);
      const target = source[kind];
      if (typeof target !== 'function') return Promise.resolve(recipeErrorOf(kind));
      return target.call(data, checked.recipe, overrides, options) as Promise<DataResult<T>>;
    };
  const scoped: UnitDataReader = {
    read: <T = unknown>(request: DataRequest, options?: DataCallOptions) => {
      if (typeof request !== 'object' || request === null) {
        return Promise.resolve({
          ok: false as const,
          error: { code: 'invalid-request' as const, message: '请求要是对象' },
        });
      }
      const raw = request.kind === 'http' ? request.url : request.kind === 'browser' ? request.url : undefined;
      const target = raw === undefined || raw === '' ? undefined : raw;
      if (target !== undefined && !allows(target)) return Promise.resolve(denyOf(target));
      return data.read<T>(request, options);
    },
    request: recipeCallOf('request'),
    requestMany: <T = unknown>(recipe: RequestRecipe, calls: RecipeCalls, options?: DataCallOptions) => {
      const checked = checkedRecipeOf(recipe);
      if ('failure' in checked) return Promise.resolve(failuresOf<T>(calls, checked.failure.error));
      const target = source.requestMany;
      if (typeof target !== 'function') return Promise.resolve(failuresOf<T>(calls, recipeErrorOf('requestMany').error));
      return target.call(data, checked.recipe, calls, options) as Promise<RecipeResults<T>>;
    },
    plan: (plan: RequestPlan, options?: DataCallOptions) => {
      const input = planInputOf(plan, false);
      if ('failure' in input) return Promise.resolve(input.failure);
      return data.plan(input.plan, options);
    },
    submit: recipeCallOf('submit'),
    submitPlan: (plan: RequestPlan, options: SubmitPlanOptions) => {
      const input = planInputOf(plan, true);
      if ('failure' in input) return Promise.resolve(input.failure);
      const target = source.submitPlan;
      if (typeof target !== 'function') return Promise.resolve(allSame(plan, recipeErrorOf('submitPlan').error));
      return target.call(data, input.plan, options);
    },
    ...(data.dispose === undefined ? {} : { dispose: () => data.dispose?.() }),
  };
  return scoped;
}
