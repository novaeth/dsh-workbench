import { describe, expect, it } from 'vitest';
import { createPluginSurface, createProbePort, createProfilePort } from '../adapter-defaults.js';
import { dshPluginsHandler } from '../../profile/dsh-plugins.js';
import { profileDirOf } from '../../supply/install/installed-module.js';

const ctx = { get: () => undefined } as never;

describe('适配器默认端口', () => {
  it('profile 默认读宿主 profile，覆盖项生效', () => {
    const port = createProfilePort();
    expect(port.dirOf).toBe(profileDirOf);
    expect(port.dshPlugins).toBe(dshPluginsHandler);
    expect(port.selfUpdateView('p')).toBeUndefined();
    const overridden = createProfilePort({ selfUpdateView: () => ({ state: 'ok' }) as never });
    expect(overridden.selfUpdateView('p')).toEqual({ state: 'ok' });
  });

  it('probe 默认什么都不探，覆盖项生效', async () => {
    const port = createProbePort();
    expect(await port.probeUnits({} as never)).toEqual([]);
    expect(port.registerPreflight({} as never)).toBeUndefined();
    expect(port.declaredPluginCommands(null).size).toBe(0);
    const overridden = createProbePort({ probeUnits: async () => [{ unit: 'x' } as never] });
    expect(await overridden.probeUnits({} as never)).toEqual([{ unit: 'x' }]);
  });

  it('plugin surface 默认没有声明与单元，覆盖项生效', async () => {
    const surface = createPluginSurface();
    expect(surface.declarationLookup(null)('demo')).toBeUndefined();
    const units = surface.createUnits({} as never);
    expect(await units.refresh()).toEqual({ units: [] });
    expect(units.report()).toEqual({ units: [] });
    units.touch();
    units.dispose();
    const overridden = createPluginSurface({
      declarationLookup: () => () => ({ pkg: 'demo', declaration: { source: 'override' } }),
    });
    expect(overridden.declarationLookup(null)('demo')).toEqual({
      pkg: 'demo',
      declaration: { source: 'override' },
    });
  });

  it('profile 覆盖项能覆盖宿主默认', () => {
    const port = createProfilePort({ dirOf: (): string | null => null });
    expect(port.dirOf(ctx)).toBeNull();
  });
});
