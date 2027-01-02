import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import type { CallOverrides, DataFailure, DataResult, PlanResults, PlanStep, RecipeCalls, RecipeResults, RequestPlan, RequestRecipe } from '@dsh-workbench/shared/host-internal/data';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import {
  allSame,
  callsProblemOf,
  PLAN_ORIGIN_UNRESOLVED,
  planOriginMissingOf,
  planProblemOf,
  recipeProblemOf,
  scriptOf,
  scriptOfMany,
  scriptOfPlan,
} from '@dsh-workbench/shared/host-internal/data';
import { allFailure, failure, seamMissingOf } from './result.js';
import { isRecord } from '@dsh-workbench/shared/host-internal/guards';


export interface DataPrepareRecipeInput {
  readonly mode: 'request' | 'submit';
  readonly recipe: RequestRecipe;
  readonly overrides?: CallOverrides | undefined;
  readonly seam?: Seam | undefined;
}

export interface DataPrepareManyInput {
  readonly mode: 'requestMany';
  readonly recipe: RequestRecipe;
  readonly calls: RecipeCalls;
  readonly seam?: Seam | undefined;
}

export interface DataPreparePlanInput {
  readonly mode: 'plan';
  readonly plan: RequestPlan;
  readonly seam?: Seam | undefined;
}

export interface DataPrepareSubmitPlanInput {
  readonly mode: 'submitPlan';
  readonly plan: RequestPlan;
  readonly idempotencyKey: string;
  readonly seam?: Seam | undefined;
}

export type DataPrepareInput =
  | DataPrepareRecipeInput
  | DataPrepareManyInput
  | DataPreparePlanInput
  | DataPrepareSubmitPlanInput;

export type PlanScriptOf = (
  plan: RequestPlan,
  prior?: Readonly<Record<string, { readonly value: unknown }>>,
) => DataResult<string>;

export interface DataPrepared {
  readonly ok: true;
  readonly seam: Seam;
}

export interface DataPreparedScript extends DataPrepared {
  readonly script: string;
}

export interface DataPreparedRecipe extends DataPrepared {
  readonly scriptOf: () => DataResult<string>;
}

export interface DataPreparedWritePlan extends DataPrepared {
  readonly scriptOf: PlanScriptOf;
}

export interface DataPrepareRejection<TFailure> {
  readonly ok: false;
  readonly result: TFailure;
}

function rejected<TFailure>(result: TFailure): DataPrepareRejection<TFailure> {
  return { ok: false, result };
}

function hasOwnIdempotencyKey(step: PlanStep): boolean {
  const headers = step.request.headers ?? {};
  return Object.keys(headers).some((one) => one.toLowerCase() === 'idempotency-key');
}

function prepareRecipe(
  input: DataPrepareRecipeInput,
): DataPreparedRecipe | DataPrepareRejection<DataFailure> {
  const { recipe, overrides, seam } = input;
  const problem = recipeProblemOf(recipe, overrides);
  if (problem !== undefined) return rejected(failure('invalid-request', problem));
  if (recipe.origin === undefined || recipe.origin === '') {
    return rejected(failure('invalid-request', '这条配方只写了 site，没经过宿主解析'));
  }
  if (input.mode === 'request' && recipe.request.method !== 'GET') {
    return rejected(failure('invalid-request', 'request 只读 GET；写走 submit'));
  }
  if (seam === undefined) return rejected(failure('invalid-request', seamMissingOf('browser-read')));
  return {
    ok: true,
    seam,
    scriptOf: () => {
      try {
        return { ok: true, data: scriptOf(recipe, overrides) };
      } catch (error) {
        return failure('invalid-request', messageOf(error));
      }
    },
  };
}

function prepareMany(
  input: DataPrepareManyInput,
): DataPreparedScript | DataPrepareRejection<RecipeResults> {
  const { recipe, calls, seam } = input;
  const names = isRecord(calls) ? Object.keys(calls) : [];
  const fail = (message: string): DataPrepareRejection<RecipeResults> =>
    rejected(allFailure(names, 'invalid-request', message));
  const problem = callsProblemOf(recipe, calls);
  if (problem !== undefined) return fail(problem);
  if (recipe.origin === undefined || recipe.origin === '') {
    return fail('这条配方只写了 site，没经过宿主解析');
  }
  if (recipe.request.method !== 'GET') return fail('requestMany 只读 GET；写走 submit');
  if (seam === undefined) return fail(seamMissingOf('browser-read'));
  try {
    return { ok: true, seam, script: scriptOfMany(recipe, calls) };
  } catch (error) {
    return fail(messageOf(error));
  }
}

function planRejectionOf(plan: RequestPlan, message: string): DataPrepareRejection<PlanResults> {
  return rejected(allSame(plan, { code: 'invalid-request', message }));
}

function planProblemRejectionOf(plan: RequestPlan): DataPrepareRejection<PlanResults> | undefined {
  const problem = planProblemOf(plan)[0];
  if (problem !== undefined) return planRejectionOf(plan, `${problem.path}: ${problem.problem}`);
  if (planOriginMissingOf(plan)) return planRejectionOf(plan, PLAN_ORIGIN_UNRESOLVED);
  return undefined;
}

function preparePlan(input: DataPreparePlanInput): DataPreparedScript | DataPrepareRejection<PlanResults> {
  const { plan, seam } = input;
  if (seam === undefined) return planRejectionOf(plan, seamMissingOf('browser-read'));
  const invalid = planProblemRejectionOf(plan);
  if (invalid !== undefined) return invalid;
  try {
    return { ok: true, seam, script: scriptOfPlan(plan) };
  } catch (error) {
    return planRejectionOf(plan, messageOf(error));
  }
}

function prepareSubmitPlan(
  input: DataPrepareSubmitPlanInput,
): DataPreparedWritePlan | DataPrepareRejection<PlanResults> {
  const { plan, seam } = input;
  if (seam === undefined) return planRejectionOf(plan, seamMissingOf('write'));
  if (input.idempotencyKey.trim() === '') return planRejectionOf(plan, 'submitPlan 要一个非空的幂等键');
  const invalid = planProblemRejectionOf(plan);
  if (invalid !== undefined) return invalid;
  for (const step of plan.steps) {
    if (step.request.method === 'GET') return planRejectionOf(plan, `第 ${step.name} 步是 GET：写计划只收写请求`);
    if (hasOwnIdempotencyKey(step)) {
      return planRejectionOf(plan, `第 ${step.name} 步自己带了 Idempotency-Key：交给 submitPlan 的 idempotencyKey 统一加`);
    }
    if (step.repeat !== undefined || step.while !== undefined) {
      return planRejectionOf(plan, `第 ${step.name} 步带分页：写计划不支持分页`);
    }
  }
  return {
    ok: true,
    seam,
    scriptOf: (partial, prior) => {
      try {
        return { ok: true, data: scriptOfPlan(partial, prior) };
      } catch (error) {
        return failure('invalid-request', messageOf(error));
      }
    },
  };
}

export function prepareDataOf(input: DataPrepareRecipeInput): DataPreparedRecipe | DataPrepareRejection<DataFailure>;
export function prepareDataOf(input: DataPrepareManyInput): DataPreparedScript | DataPrepareRejection<RecipeResults>;
export function prepareDataOf(input: DataPreparePlanInput): DataPreparedScript | DataPrepareRejection<PlanResults>;
export function prepareDataOf(
  input: DataPrepareSubmitPlanInput,
): DataPreparedWritePlan | DataPrepareRejection<PlanResults>;
export function prepareDataOf(
  input: DataPrepareInput,
):
  | DataPreparedScript
  | DataPreparedRecipe
  | DataPreparedWritePlan
  | DataPrepareRejection<DataFailure | RecipeResults | PlanResults> {
  switch (input.mode) {
    case 'request':
    case 'submit':
      return prepareRecipe(input);
    case 'requestMany':
      return prepareMany(input);
    case 'plan':
      return preparePlan(input);
    case 'submitPlan':
      return prepareSubmitPlan(input);
  }
}
