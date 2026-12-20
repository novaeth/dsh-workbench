import { randomUUID } from 'node:crypto';
import type { ProgressStage } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  OPENCLI_PIN,
  OPENCLI_PIN_ENV,
  checkVersionRange,
  pluginFieldAt,
  requireSupply,
  runtimePinOf,
  param,
  mapWithLimit,
  now,
  type RouteTable,
  type Seam,
  type SupplyPort,
} from '@dsh-workbench/shared/host';
import type { InstalledPlugin, InstalledPluginsPayload } from '@/shared/api/installed-plugins';
import { INSTALLED_PLUGINS_ROUTE } from '@/shared/api/installed-plugins';
import type { MarketJournal } from '@/shared/api/host/market/market-journal';
import type { PluginLedger } from './plugin-ledger';
import { pluginDirOf, pluginOnDisk } from './plugin-name';

const PLUGIN_PROBE_CONCURRENCY = 4;

export interface PluginCheckProgress {
  readonly done: number;
  readonly total: number;
  readonly stage: ProgressStage;
  readonly part: 'plugins';
}

interface PluginCheckRead {
  running(done: number, total: number): void;
  finish(): void;
  fail(): void;
}

function pluginProbeable(local: boolean | undefined, registry: string | undefined, seam: Seam | undefined): boolean {
  return seam !== undefined && local !== true && registry !== undefined;
}

function beginPluginCheck(journal: MarketJournal, total: number): PluginCheckRead {
  const readId = randomUUID();
  journal.readStart({
    readId,
    purpose: 'check',
    scope: { mode: 'all' },
    progress: { kind: 'targets', done: 0, total, stage: 'check', part: 'plugins', at: now() },
  });
  return {
    running: (done, counted) => {
      journal.readProgress(readId, {
        kind: 'targets',
        done,
        total: counted,
        stage: 'check',
        part: 'plugins',
        at: now(),
      });
    },
    finish: () => journal.readComplete(readId, 'unchecked'),
    fail: () => journal.readFailed(readId, 'probe-error'),
  };
}

export async function installedPlugins(options: {
  readonly ledger: PluginLedger;
  readonly runtimeLabel?: string | undefined;
  readonly runtimeField?: string | undefined;
  readonly seam?: Seam | undefined;
  readonly force?: boolean;
  readonly check?: boolean;
  readonly prereleaseChannels?: readonly string[];
  readonly supply?: SupplyPort | undefined;
  readonly readRegistry?: ((pkg: string) => string | undefined) | undefined;
  readonly onProgress?: ((progress: PluginCheckProgress) => void) | undefined;
}): Promise<readonly InstalledPlugin[]> {
  const { ledger, seam, force = false, check = true, prereleaseChannels = [] } = options;
  const supply = options.supply ?? requireSupply();
  const runtime = runtimePinOf(OPENCLI_PIN, OPENCLI_PIN_ENV);
  const runtimeProblemOf = (entry: {
    readonly package: string;
    readonly local?: boolean | undefined;
    readonly name?: string | undefined;
  }): { readonly label: string; readonly need: string; readonly have: string } | undefined => {
    const manifest = options.ledger.pluginFiles?.manifest ?? '';
    if (manifest === '') return undefined;
    const field = options.runtimeField ?? '';
    if (field === '') return undefined;
    const range = pluginFieldAt(pluginDirOf(entry, options.ledger.pluginFiles), manifest, field);
    if (range === undefined) return undefined;
    return checkVersionRange(range, runtime) === 'unsatisfied'
      ? { label: options.runtimeLabel ?? '', need: range, have: runtime }
      : undefined;
  };
  const entries = ledger.list();
  const registryOf = (entry: { readonly package: string; readonly registry?: string | undefined }): string | undefined =>
    options.readRegistry?.(entry.package) ?? entry.registry;
  const probeable = entries.filter((entry) => pluginProbeable(entry.local, registryOf(entry), seam));
  const total = probeable.length;
  let done = 0;
  const complete = (): void => {
    done += 1;
    options.onProgress?.({ done, total, stage: 'check', part: 'plugins' });
  };
  const rows = await mapWithLimit(entries, PLUGIN_PROBE_CONCURRENCY, async (entry) => {
    const runtimeProblem = runtimeProblemOf(entry);
    const registry = registryOf(entry);
    const probe = pluginProbeable(entry.local, registry, seam);
    const release = probe
      ? await supply.probeRelease({
          seam: seam as Seam,
          package: entry.package,
          registry: registry as string,
          force,
          check,
          prereleaseChannels,
        })
      : undefined;
    if (probe) complete();
    return {
      pkg: entry.package,
      ...(entry.name === undefined ? {} : { name: entry.name }),
      ...(release === undefined
        ? {}
        : {
            installed: release.installed,
            ...(release.latest === undefined ? {} : { latest: release.latest }),
          }),
      ...(entry.local === true ? { local: true } : {}),
      ...(registry === undefined ? {} : { registry }),
      ...(entry.installedAt === undefined ? {} : { installedAt: entry.installedAt }),
      ...(pluginOnDisk(entry, ledger.pluginFiles) ? {} : { broken: true }),
      ...(runtimeProblem === undefined ? {} : { runtimeProblem }),
    } satisfies InstalledPlugin;
  });
  return rows;
}

type PluginRoutesOptions = {
  readonly ledger: PluginLedger;
  readonly runtimeLabel?: string | undefined;
  readonly runtimeField?: string | undefined;
  readonly seam?: Seam | undefined;
  readonly prereleaseChannels?: (() => readonly string[]) | undefined;
  readonly supply?: SupplyPort | undefined;
  readonly readRegistry?: ((pkg: string) => string | undefined) | undefined;
  readonly journal?: MarketJournal | undefined;
};

function pluginsReadOptions(
  options: PluginRoutesOptions,
  search: URLSearchParams,
  check: boolean,
  onProgress: ((progress: PluginCheckProgress) => void) | undefined,
): Parameters<typeof installedPlugins>[0] {
  const base = {
    ledger: options.ledger,
    ...(options.readRegistry === undefined ? {} : { readRegistry: options.readRegistry }),
    force: param(search, 'force') === '1',
    check,
    prereleaseChannels: options.prereleaseChannels?.() ?? [],
  };
  const labels = {
    ...(options.runtimeLabel === undefined ? {} : { runtimeLabel: options.runtimeLabel }),
    ...(options.runtimeField === undefined ? {} : { runtimeField: options.runtimeField }),
    ...(options.seam === undefined ? {} : { seam: options.seam }),
    ...(options.supply === undefined ? {} : { supply: options.supply }),
    ...(onProgress === undefined ? {} : { onProgress }),
  };
  return { ...base, ...labels };
}

export function pluginRoutes(options: PluginRoutesOptions): RouteTable {
  return {
    [INSTALLED_PLUGINS_ROUTE]: async (search) => {
      const check = param(search, 'check') !== '0';
      const journal = options.journal;
      const tracked =
        check && journal !== undefined
          ? beginPluginCheck(
              journal,
              options.ledger.list().filter((entry) =>
                pluginProbeable(
                  entry.local,
                  options.readRegistry?.(entry.package) ?? entry.registry,
                  options.seam,
                ),
              ).length,
            )
          : undefined;
      const onProgress =
        tracked === undefined
          ? undefined
          : (progress: PluginCheckProgress): void => {
              tracked.running(progress.done, progress.total);
            };
      try {
        const plugins = await installedPlugins(pluginsReadOptions(options, search, check, onProgress));
        tracked?.finish();
        const payload: InstalledPluginsPayload = { plugins };
        return { ok: true, ...payload };
      } catch (error) {
        tracked?.fail();
        throw error;
      }
    },
  };
}
