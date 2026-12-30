import type { DataReader, PlanResults } from '@dsh-workbench/shared';
import type { CoreAdapterSet } from '@dsh-workbench/shared/host';
import { ADAPTER_SET_API_VERSION } from '@dsh-workbench/shared/host';
import { fakeRuntimePort, fakeSupplyPorts, createMarkerDataReader } from '@dsh-workbench/shared/testing';

export const FIXTURE_MARKER = { adapterSet: 'fixture' } as const;

const data: DataReader = {
  ...createMarkerDataReader(FIXTURE_MARKER),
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

const supplyPort = fakeSupplyPorts();

export function createAdapterSet(): CoreAdapterSet {
  return {
    apiVersion: ADAPTER_SET_API_VERSION,
    id: '@dsh-workbench/adapter-fixture',
    version: '0.0.0',
    data,
    supply: supplyPort,
    runtime: fakeRuntimePort({ console: false, pluginMarket: false, browserBridge: false }),
  };
}
