import type { AdapterSet } from '../host/adapters/adapters.js';
import { ADAPTER_METHODS, SUPPLY_METHODS } from '../host/adapters/adapter-shape.js';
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
    const record = value as Record<string, unknown>;
    if (key === 'supply') {
      const env = record['env'];
      const modules = record['modules'];
      if (typeof env !== 'object' || env === null || typeof modules !== 'object' || modules === null) return false;
      const envRecord = env as Record<string, unknown>;
      const moduleRecord = modules as Record<string, unknown>;
      return (
        SUPPLY_METHODS.env.every((method) => typeof envRecord[method] === 'function') &&
        SUPPLY_METHODS.modules.every((method) => typeof moduleRecord[method] === 'function')
      );
    }
    const methods = ADAPTER_METHODS[key as keyof typeof ADAPTER_METHODS];
    if (methods === undefined) return false;
    return methods.every((method) => typeof record[method] === 'function');
  });
}

export function fakeSupplyPort(): SupplyPort {
  return fakeAdapterSet().supply;
}
