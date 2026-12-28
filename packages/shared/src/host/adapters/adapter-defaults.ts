import type { PluginSurface, ProbePort, ProfilePort, RuntimePort } from './port-types.js';
import { profileDirOf } from '../supply/install/installed-module.js';
import { packageRootOf } from '../supply/install/module-root.js';

export function createProfilePort(overrides: Partial<ProfilePort> = {}): ProfilePort {
  return {
    dirOf: profileDirOf,
    selfUpdateView: () => undefined,
    ...overrides,
  };
}

export function createProbePort(overrides: Partial<ProbePort> = {}): ProbePort {
  return {
    probeUnits: async () => [],
    registerPreflight: () => undefined,
    ...overrides,
  };
}

export function createPluginSurface(overrides: Partial<PluginSurface> = {}): PluginSurface {
  return {
    declarationLookup: () => () => undefined,
    createUnits: () => ({
      refresh: async () => ({ units: [] }),
      touch: () => undefined,
      report: () => ({ units: [] }),
      dispose: () => undefined,
    }),
    declaredPluginCommands: () => new Map(),
    ...overrides,
  };
}

export function createRuntimePort(overrides: Partial<RuntimePort> = {}): RuntimePort {
  return {
    packageRoot: packageRootOf,
    capabilities: () => ({ console: false, pluginMarket: false, browserBridge: false }),
    commands: () => ({}),
    runners: () => ({}),
    health: () => ({}),
    seed: () => undefined,
    ...overrides,
  };
}
