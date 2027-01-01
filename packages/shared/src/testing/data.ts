import { DATA_READER_MISSING_MESSAGE } from '../contract/readers/data.js';
import type { DataError, DataReader, DataRequest, DataResult, PlanResults, RequestPlan } from '../contract/readers/data.js';
import { allSame } from '../host/data/plan-results.js';
import { missingDataReaderOf, type UnitDataReader } from '../host/unit/face/unit-data.js';

const NO_DATA: DataError = { code: 'invalid-request', message: DATA_READER_MISSING_MESSAGE };

export function createFailingDataReader(error: DataError): DataReader {
  return {
    read: async <T = unknown>(): Promise<DataResult<T>> => ({ ok: false, error }),
    plan: async (request: RequestPlan): Promise<PlanResults> => allSame(request, error),
  };
}

export function createNoopDataReader(): DataReader {
  return createFailingDataReader(NO_DATA);
}

export function createNoopUnitDataReader(): UnitDataReader {
  return missingDataReaderOf(NO_DATA.message);
}

export function createMarkerDataReader(marker: unknown): DataReader {
  return {
    read: async <T = unknown>(): Promise<DataResult<T>> => ({ ok: true, data: marker as unknown as T }),
    plan: async (): Promise<PlanResults> => ({}),
  };
}

export function createFakeDataReader(
  reply: unknown | ((request: DataRequest, index: number) => unknown) = { ok: true, data: null },
): DataReader & { readonly requests: readonly DataRequest[] } {
  const requests: DataRequest[] = [];
  return {
    requests,
    read: async <T = unknown>(request: DataRequest): Promise<DataResult<T>> => {
      const index = requests.length;
      requests.push(request);
      return (typeof reply === 'function' ? reply(request, index) : reply) as DataResult<T>;
    },
    plan: async (request: RequestPlan): Promise<PlanResults> =>
      Object.fromEntries(request.steps.map((step) => [step.name, { ok: true, data: null }])) as PlanResults,
  };
}

export const fakeDataReader = createFakeDataReader;
