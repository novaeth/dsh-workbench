import { hostOsOf } from '@dsh-workbench/shared/host-internal/platform';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import { readPluginSites, type PluginCommandSet, type ReadPluginSitesOptions } from './plugin-sites.js';

export interface PluginCatalogSnapshot {
  readonly ok: boolean;
  readonly at: number;
  readonly sets: readonly PluginCommandSet[];
  readonly problems: readonly string[];
}

export interface PluginCatalog {
  refresh(): Promise<PluginCatalogSnapshot>;
  snapshot(): PluginCatalogSnapshot;
}

export type PluginCatalogOptions = Omit<ReadPluginSitesOptions, 'seam' | 'platform'> & {
  readonly seam?: Seam | undefined;
  readonly platform?: HostOs | undefined;
};

export function createPluginCatalog(options: PluginCatalogOptions): PluginCatalog {
  let current: PluginCatalogSnapshot = {
    ok: false,
    at: 0,
    sets: [],
    problems: ['还没探过 opencli 的插件命令面'],
  };

  function fail(problem: string): PluginCatalogSnapshot {
    current = { ok: false, at: now(), sets: current.sets, problems: [problem] };
    return current;
  }

  async function refresh(): Promise<PluginCatalogSnapshot> {
    const result = await readPluginSites({
      seam: options.seam,
      command: options.command,
      platform: options.platform ?? hostOsOf(),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    if (!result.ok) return fail(result.failure);
    current = { ok: true, at: now(), sets: result.sets, problems: result.problems };
    return current;
  }

  return { refresh, snapshot: () => current };
}
