import type { ModuleVersion, WorkbenchVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketInstalledModule } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';

function byPkgOf<T extends { readonly pkg: string }>(items: readonly T[]): ReadonlyMap<string, T> {
  return new Map(items.map((item) => [item.pkg, item] as const));
}

function mapByPkg<T extends { readonly pkg: string }, P extends { readonly pkg: string }>(
  items: readonly T[],
  previous: readonly P[],
  combine: (item: T, old: P | undefined) => T,
): readonly T[] {
  if (previous.length === 0) return items;
  const byPkg = byPkgOf(previous);
  return items.map((item) => combine(item, byPkg.get(item.pkg)));
}

export function withMarketUpdates(
  modules: readonly ModuleVersion[],
  rows: readonly MarketInstalledModule[],
): readonly ModuleVersion[] {
  return mapByPkg(modules, rows, (module, row) =>
    row === undefined ? module : { ...module, latest: row.version, market: row },
  );
}

export function withPreviousLatest(
  modules: readonly ModuleVersion[],
  previous: readonly ModuleVersion[],
): readonly ModuleVersion[] {
  return mapByPkg(modules, previous, (module, old) => {
    if (old === undefined) return module;
    const sameInstalled = old.installed === module.installed;
    const carriedLatest = module.latest === undefined && sameInstalled && old.latest !== undefined;
    const carriedUnavailable = module.latest === undefined && sameInstalled && old.latestUnavailable !== undefined;
    return {
      ...module,
      ...(carriedLatest
        ? {
            latest: old.latest,
            ...(old.market === undefined ? {} : { market: old.market }),
            ...(old.latestBlocked === undefined ? {} : { latestBlocked: old.latestBlocked }),
          }
        : {}),
      ...(module.latestUnavailable === undefined && carriedUnavailable
        ? { latestUnavailable: old.latestUnavailable }
        : {}),
    };
  });
}

export function withPreviousPluginLatest(
  plugins: readonly InstalledPlugin[],
  previous: readonly InstalledPlugin[],
): readonly InstalledPlugin[] {
  return mapByPkg(plugins, previous, (plugin, old) => {
    if (old === undefined || plugin.latest !== undefined || old.latest === undefined) return plugin;
    if (plugin.installed === undefined || old.installed === undefined) return plugin;
    if (plugin.installed !== old.installed) return plugin;
    return { ...plugin, latest: old.latest };
  });
}

export function withPreviousWorkbenchLatest(
  next: WorkbenchVersion | null,
  previous: WorkbenchVersion | null,
): WorkbenchVersion | null {
  if (next === null || previous === null || next.pkg !== previous.pkg) return next;
  if (next.latest === undefined) {
    if (previous.latest === undefined) return next;
    return {
      ...next,
      latest: previous.latest,
      ...(previous.latestBlocked === undefined ? {} : { latestBlocked: previous.latestBlocked }),
    };
  }
  if (
    next.latestBlocked === undefined &&
    previous.latestBlocked !== undefined &&
    next.latest === previous.latest
  ) {
    return { ...next, latestBlocked: previous.latestBlocked };
  }
  return next;
}

export function withoutMarketUpdate(module: ModuleVersion): ModuleVersion {
  if (module.market === undefined) return module;
  const {
    latest: _latest,
    latestBlocked: _latestBlocked,
    latestUnavailable: _latestUnavailable,
    market: _market,
    ...rest
  } = module;
  return rest;
}
