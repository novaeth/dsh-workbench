import type { MarketSnapshotPlugin } from '../../contract/protocol/market-activity.js';

function presentOf<T extends object>(input: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) out[key] = value;
  }
  return out as Partial<T>;
}

export function marketSnapshotPluginOf(entry: Omit<MarketSnapshotPlugin, 'kind'>): MarketSnapshotPlugin {
  return {
    kind: 'runtime-plugin',
    pkg: entry.pkg,
    ...presentOf({
      name: entry.name,
      installed: entry.installed,
      latest: entry.latest,
      local: entry.local === true ? true : undefined,
      broken: entry.broken === true ? true : undefined,
      runtimeProblem: entry.runtimeProblem,
    }),
  };
}
