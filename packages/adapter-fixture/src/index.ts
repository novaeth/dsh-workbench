import type { DataReader, DataRequest, DataResult, PlanResults, RecipeCalls, RecipeResults, RequestRecipe } from '@dsh-workbench/shared';
import type { CoreAdapterSet, EnvSupplyPort } from '@dsh-workbench/shared/host';
import { ADAPTER_SET_API_VERSION } from '@dsh-workbench/shared/host';
import { EMPTY_ENV_SUPPLY, EMPTY_PROBE_PORT, EMPTY_PROFILE_PORT } from '@dsh-workbench/shared/testing';

export const FIXTURE_MARKER = { adapterSet: 'fixture' } as const;

const data: DataReader = {
  async read<T = unknown>(_request: DataRequest): Promise<DataResult<T>> {
    return { ok: true, data: FIXTURE_MARKER as T };
  },
  async request<T = unknown>(_recipe: RequestRecipe): Promise<DataResult<T>> {
    return { ok: true, data: FIXTURE_MARKER as T };
  },
  async requestMany<T = unknown>(_recipe: RequestRecipe, _calls: RecipeCalls): Promise<RecipeResults<T>> {
    return {};
  },
  async submit<T = unknown>(_recipe: RequestRecipe): Promise<DataResult<T>> {
    return { ok: true, data: FIXTURE_MARKER as T };
  },
  async plan(request): Promise<PlanResults> {
    return Object.fromEntries(
      request.steps.map((step) => [step.name, { ok: true as const, data: { ...FIXTURE_MARKER, step: step.name } }]),
    ) as PlanResults;
  },
  submitPlan(request, _options): Promise<PlanResults> {
    return Promise.resolve(
      Object.fromEntries(
        request.steps.map((step) => [step.name, { ok: true as const, data: { ...FIXTURE_MARKER, step: step.name } }]),
      ) as PlanResults,
    );
  },
};

const supply: EnvSupplyPort = EMPTY_ENV_SUPPLY;

const profile = EMPTY_PROFILE_PORT;

const probe = EMPTY_PROBE_PORT;

export function createAdapterSet(): CoreAdapterSet {
  return {
    apiVersion: ADAPTER_SET_API_VERSION,
    id: '@dsh-workbench/adapter-fixture',
    version: '0.0.0',
    data,
    supply,
    profile,
    probe,
  };
}
