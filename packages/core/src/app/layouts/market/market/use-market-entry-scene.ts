import { useCallback, useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import { useCapabilityMap } from '@/shared/hooks/runtime/use-capability-gate';
import type { TitleResolve } from '../../rightbar/market-rows/market-names';
import { marketNamesOf } from '../../rightbar/market-rows/market-view-text';
import type { MarketRow, SharedRow } from '../../rightbar/market-rows/market-rows';
import { marketUpdatesOf, withClientRefusals } from '../../rightbar/market-rows/market-rows';
import { marketPluginReadOf } from '../../rightbar/market-rows/market-plugins-held';
import { workbenchRow } from '../../rightbar/market-rows/market-workbench-row';
import { marketSceneRowsOf } from './market-scene-rows';
import { useModuleVersions, type ModuleVersionsView } from './use-module-versions';

export function useUnitsValue<T>(units: ClientUnitRegistry, read: (source: ClientUnitRegistry) => T): T {
  const subscribe = useCallback((listener: () => void) => units.subscribe(listener), [units]);
  const revision = useCallback(() => units.version(), [units]);
  useSyncExternalStore(subscribe, revision);
  return read(units);
}

export interface MarketEntryScene {
  readonly versions: ModuleVersionsView;
  readonly displayRows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly checking: boolean;
}

export function useMarketEntryScene(
  units: ClientUnitRegistry,
  t: Translate,
  titleOf: TitleResolve,
): MarketEntryScene {
  const manifests = useUnitsValue(units, (source) => source.manifests());
  const installable = useUnitsValue(units, (source) => source.installable());
  const versions = useModuleVersions();
  const capability = useCapabilityMap(0);
  const refusals = units.refusals();
  const installed =
    versions.modules === null ? undefined : withClientRefusals(versions.modules, refusals);
  const scene = marketSceneRowsOf({
    manifests,
    installable,
    capabilities: capability.capabilities,
    updates: marketUpdatesOf(versions.modules),
    installed,
    refusals,
    names: marketNamesOf(t, installed ?? [], titleOf),
  });
  const pluginList = marketPluginReadOf(versions.plugins, new Set<string>(), {}).rows;
  const self = workbenchRow(versions.workbench, versions.selfUpdate, null);
  return {
    versions,
    displayRows: [
      ...(self === undefined ? [] : [self]),
      ...scene.rows,
      ...scene.installedList,
      ...pluginList,
    ],
    shared: scene.shared,
    checking: capability.checking || versions.checking || capability.checkedAt === null,
  };
}
