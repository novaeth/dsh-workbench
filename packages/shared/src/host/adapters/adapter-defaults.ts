import type { PluginSurface, ProbePort, ProfilePort } from './port-types.js';
import { dshPluginsHandler } from '../profile/dsh-plugins.js';
import { profileDirOf } from '../supply/install/installed-module.js';

export function createProfilePort(overrides: Partial<ProfilePort> = {}): ProfilePort {
  return {
    dirOf: profileDirOf,
    dshPlugins: dshPluginsHandler,
    selfUpdateView: () => undefined,
    ...overrides,
  };
}

export function createProbePort(overrides: Partial<ProbePort> = {}): ProbePort {
  return {
    probeUnits: async () => [],
    registerPreflight: () => undefined,
    declaredPluginCommands: () => new Map(),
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
    ...overrides,
  };
}
