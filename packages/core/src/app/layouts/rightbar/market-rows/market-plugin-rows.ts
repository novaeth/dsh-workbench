import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import { finalizeRow } from './market-row-projection';
import type { MarketRow } from './market-rows';

function noteOf(plugin: InstalledPlugin): MarketRow['note'] {
  if (plugin.broken === true) {
    return {
      key: 'panels.market.pluginBroken' as const,
      params: {} as Readonly<Record<string, string>>,
      tone: 'alert' as const,
    };
  }
  if (plugin.local === true) return undefined;
  return undefined;
}

export function installedPluginRows(
  plugins: readonly InstalledPlugin[],
  defaults: ReadonlySet<string> = new Set(),
  changed: Readonly<Record<string, number>> = {},
): MarketRow[] {
  return plugins.map((plugin) => {
    const id = `plugin:${plugin.pkg}`;
    const name = plugin.name ?? plugin.pkg;
    const outdated =
      plugin.installed !== undefined && plugin.latest !== undefined && plugin.latest !== plugin.installed;
    const note = noteOf(plugin);
    const version =
      plugin.installed === undefined
        ? undefined
        : {
            installed: plugin.installed,
            ...(plugin.latest === undefined ? {} : { latest: plugin.latest }),
          };
    return finalizeRow({
      id,
      kind: 'plugin',
      titleKey: plugin.pkg,
      label: name,
      state: outdated ? 'outdated' : plugin.broken === true ? 'broken' : 'installed',
      ...(plugin.broken === true ? { stateKey: 'panels.market.pluginBrokenShort' } : {}),
      ...(plugin.local === true ? { local: true } : {}),
      ...(plugin.installed !== undefined && plugin.local !== true ? { registryManaged: true } : {}),
      defaultShown: defaults.has(id),
      defaultKind: 'background',
      defaultChanged: changed[id] ?? 0,
      ...(note === undefined ? {} : { note }),
      ...(plugin.registry === undefined ? {} : { registry: plugin.registry }),
      ...(plugin.installedAt === undefined ? {} : { installedAt: plugin.installedAt }),
      ...(plugin.runtimeProblem === undefined ? {} : { runtimeProblem: plugin.runtimeProblem }),
      pkg: plugin.pkg,
      ...(version === undefined ? {} : { version }),
      canInstall: false,
      canUpdate: outdated,
      canUninstall: true,
      updateFix: false,
      updateDependency: false,
      askAgent: false,
      installDeps: false,
      removeViaBundle: false,
      broken: plugin.broken === true,
    });
  });
}
