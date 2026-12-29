import type { AdapterSet } from '../host/adapters/adapters.js';
import { ADAPTER_METHODS } from '../host/adapters/adapter-shape.js';
import type { SupplyPort } from '../host/adapters/port-types.js';
import { ADAPTER_SET_API_VERSION } from '../host/adapters/adapters.js';
import { fakeAdapterPorts, mergeFakeOverrides } from './fake-ports.js';
import type { FakeAdapterSetOverrides } from './fake-ports.js';

export function fakeAdapterSet(overrides: FakeAdapterSetOverrides = {}): AdapterSet {
  const base: AdapterSet = {
    apiVersion: ADAPTER_SET_API_VERSION,
    id: 'fake-adapter-set',
    version: '0.0.0',
    ...fakeAdapterPorts(),
  };
  return mergeFakeOverrides(base, overrides, (key, value) => {
    if (typeof value !== 'object' || value === null) return false;
    const methods = ADAPTER_METHODS[key as keyof typeof ADAPTER_METHODS];
    if (methods === undefined) return false;
    const record = value as Record<string, unknown>;
    return methods.every((method) => typeof record[method] === 'function');
  });
}

export function fakeSupplyPort(): SupplyPort {
  const set = fakeAdapterSet();
  return { env: set.supply, modules: set.modules };
}
