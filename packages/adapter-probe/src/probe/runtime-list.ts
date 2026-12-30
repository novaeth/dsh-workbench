import { readPluginSites } from '@dsh-workbench/adapter-supply';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';
import type { InstalledPluginSite } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';

export interface RuntimeProbe {
  readonly list?: readonly unknown[] | undefined;
  readonly failure?: string | undefined;
}

export async function runtimeList(options: {
  seam: Seam;
  command: string;
  needsPlugins: boolean;
  platform: HostOs;
}): Promise<RuntimeProbe> {
  if (!options.needsPlugins) return {};
  return adapterRuntimeList(options);
}

export type AdapterPluginSitesResult =
  | { readonly ok: true; readonly sites: readonly InstalledPluginSite[] }
  | { readonly ok: false; readonly failure: string };

export async function adapterPluginSitesOf(options: {
  seam: Seam;
  command: string;
  platform: HostOs;
}): Promise<AdapterPluginSitesResult> {
  const listed = await readPluginSites({
    seam: options.seam,
    command: options.command,
    platform: options.platform,
  });
  if (!listed.ok) return { ok: false, failure: listed.failure };
  return { ok: true, sites: listed.sites };
}

async function adapterRuntimeList(options: {
  seam: Seam;
  command: string;
  platform: HostOs;
}): Promise<RuntimeProbe> {
  const result = await adapterPluginSitesOf(options);
  return result.ok ? { list: result.sites } : { failure: result.failure };
}
