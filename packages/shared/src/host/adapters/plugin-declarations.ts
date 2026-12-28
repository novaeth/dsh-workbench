import type { AdapterSet } from './adapters.js';

export function declaredPluginCommandsOf(
  set: Pick<AdapterSet, 'plugins' | 'probe'>,
  profileDir: string | null,
): ReadonlyMap<string, ReadonlySet<string>> {
  const fromPlugins = set.plugins.declaredPluginCommands;
  if (typeof fromPlugins === 'function') return fromPlugins.call(set.plugins, profileDir);
  const legacy = set.probe.declaredPluginCommands;
  if (typeof legacy === 'function') return legacy.call(set.probe, profileDir);
  return new Map();
}
