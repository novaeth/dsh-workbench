import { describe, expect, it } from 'vitest';
import type { AdapterSet } from '../adapters.js';
import { declaredPluginCommandsOf } from '../plugin-declarations.js';

const pluginsMap = new Map([['demo', new Set(['demo_list'])]]);
const legacyMap = new Map([['demo', new Set(['old_list'])]]);

function setOf(plugins: AdapterSet['plugins'], probe: AdapterSet['probe']): Pick<AdapterSet, 'plugins' | 'probe'> {
  return { plugins, probe };
}

const plugins = {
  declarationLookup: () => () => undefined,
  createUnits: () => ({ refresh: async () => ({}), touch: () => {}, report: () => ({}), dispose: () => {} }),
} as const;

const probe = {
  probeUnits: async () => [],
  registerPreflight: () => {},
} as const;

describe('插件命令声明：新位置优先，旧位置兼容', () => {
  it('插件面给了就用它，不看 probe 里的旧位置', () => {
    const set = setOf(
      { ...plugins, declaredPluginCommands: () => pluginsMap },
      { ...probe, declaredPluginCommands: () => legacyMap },
    );
    expect(declaredPluginCommandsOf(set, '/p')).toBe(pluginsMap);
  });

  it('旧集合只在 probe 里给 → 照旧读得到', () => {
    const set = setOf(plugins, { ...probe, declaredPluginCommands: () => legacyMap });
    expect(declaredPluginCommandsOf(set, '/p')).toBe(legacyMap);
  });

  it('两处都没有 → 空表，不抛', () => {
    expect(declaredPluginCommandsOf(setOf(plugins, probe), '/p').size).toBe(0);
  });
});
