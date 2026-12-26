import { useCallback, useSyncExternalStore } from 'react';
import type { CapabilityPayload, Translate, UnitManifest } from '@dsh-workbench/shared';
import { marketCapabilityUsable } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { useCapabilityMap, type CapabilityMapView } from '@/shared/hooks/runtime/use-capability-gate';
import type { InstalledWorkbenchModule, MarketRow, ModuleUpdateMap, SharedRow } from '../../rightbar/market-rows/market-rows';
import { marketUpdatesOf, withClientRefusals } from '../../rightbar/market-rows/market-rows';
import type { MarketNameMap, TitleResolve } from '../../rightbar/market-rows/market-names';
import type { MarketFailure } from '../../rightbar/market-rows/market-row-types';
import { marketNamesOf, useHeldRow } from '../../rightbar/market-rows/market-view-text';
import { heldIdOf, pinnedRowOf, removingIdOf, type Pending } from '../../rightbar/market-rows/market-pending-rows';
import { marketPluginReadOf } from '../../rightbar/market-rows/market-plugins-held';
import { workbenchRow } from '../../rightbar/market-rows/market-workbench-row';
import { marketSceneRowsOf, type MarketRefusal, type MarketSceneInput as MarketSceneRowsInput } from './market-scene-rows';
import { useModuleVersions, type ModuleVersionsView } from './use-module-versions';

export function marketUnitUsableOf(
  capabilities: Readonly<Record<string, CapabilityPayload>> | null | undefined,
): ReadonlyMap<string, boolean> {
  return new Map(
    Object.entries(capabilities ?? {}).map(([unit, capability]) => [unit, marketCapabilityUsable(capability)]),
  );
}

export interface MarketSceneReadInput extends MarketSceneRowsInput {
  readonly self?: MarketRow | undefined;
  readonly pluginList?: readonly MarketRow[] | undefined;
}

export interface MarketScene {
  readonly catalog: readonly UnitManifest[];
  readonly effective: CapabilityMap | null;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly installedList: readonly MarketRow[];
  readonly listedIds: ReadonlySet<string>;
  readonly displayRows: readonly MarketRow[];
  readonly unitUsable: ReadonlyMap<string, boolean>;
}

export function marketSceneOf(input: MarketSceneReadInput): MarketScene {
  const scene = marketSceneRowsOf(input);
  return {
    ...scene,
    displayRows: [
      ...(input.self === undefined ? [] : [input.self]),
      ...scene.rows,
      ...scene.installedList,
      ...(input.pluginList ?? []),
    ],
    unitUsable: marketUnitUsableOf(input.capabilities),
  };
}

export function useUnitsValue<T>(units: ClientUnitRegistry, read: (source: ClientUnitRegistry) => T): T {
  const subscribe = useCallback((listener: () => void) => units.subscribe(listener), [units]);
  const revision = useCallback(() => units.version(), [units]);
  useSyncExternalStore(subscribe, revision);
  return read(units);
}

export interface MarketSceneRead {
  readonly versions: ModuleVersionsView;
  readonly manifests: readonly UnitManifest[];
  readonly installable: ReadonlySet<string> | null | undefined;
  readonly manifestProblem: ReturnType<ClientUnitRegistry['manifestReadProblem']>;
  readonly capability: CapabilityMapView;
  readonly refusals: readonly MarketRefusal[];
  readonly scene: MarketScene;
  readonly checking: boolean;
}

export function useMarketSceneRead(units: ClientUnitRegistry, t: Translate, titleOf: TitleResolve): MarketSceneRead {
  const manifests = useUnitsValue(units, (source) => source.manifests());
  const installable = useUnitsValue(units, (source) => source.installable());
  const manifestProblem = useUnitsValue(units, (source) => source.manifestReadProblem());
  const versions = useModuleVersions();
  const capability = useCapabilityMap(0);
  const refusals = units.refusals();
  const installed =
    versions.modules === null ? undefined : withClientRefusals(versions.modules, refusals);
  const names = marketNamesOf(t, installed ?? [], titleOf);
  const pluginRead = marketPluginReadOf(versions.plugins, new Set<string>(), {});
  const self = workbenchRow(versions.workbench, versions.selfUpdate, null);
  const scene = marketSceneOf({
    manifests,
    installable,
    capabilities: capability.capabilities,
    updates: marketUpdatesOf(versions.modules),
    installed,
    refusals,
    names,
    pluginList: pluginRead.rows,
    ...(self === undefined ? {} : { self }),
  });
  return {
    versions,
    manifests,
    installable,
    manifestProblem,
    capability,
    refusals,
    scene,
    checking: capability.checking || versions.checking || capability.checkedAt === null,
  };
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
  const { versions, scene, checking } = useMarketSceneRead(units, t, titleOf);
  return { versions, displayRows: scene.displayRows, shared: scene.shared, checking };
}

export interface MarketPageSceneInput {
  readonly t: Translate;
  readonly titleOf: TitleResolve;
  readonly manifests: readonly UnitManifest[];
  readonly installable: ReadonlySet<string> | null | undefined;
  readonly capabilities: CapabilityMap | null;
  readonly updates: ModuleUpdateMap | undefined;
  readonly installed: readonly InstalledWorkbenchModule[] | undefined;
  readonly refusals: readonly MarketRefusal[] | undefined;
  readonly defaults: readonly string[];
  readonly changed: Readonly<Record<string, number>>;
  readonly pending: Pending | null;
  readonly failed: MarketFailure | null;
  readonly heldPlugins: ReadonlySet<string>;
  readonly pluginList: readonly MarketRow[];
  readonly self?: MarketRow | undefined;
}

export interface MarketPageScene {
  readonly names: MarketNameMap;
  readonly effective: CapabilityMap | null;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly installedList: readonly MarketRow[];
  readonly unitUsable: ReadonlyMap<string, boolean>;
  readonly steady: ReturnType<typeof useHeldRow>;
  readonly pinned: MarketRow | undefined;
  readonly removing: string | null;
  readonly busyId: string | null;
}

export function useMarketScene(input: MarketPageSceneInput): MarketPageScene {
  const {
    t,
    titleOf,
    manifests,
    installable,
    capabilities,
    updates,
    installed,
    refusals,
    defaults,
    changed,
    pending,
    failed,
    heldPlugins,
    pluginList,
    self,
  } = input;
  const names = marketNamesOf(t, installed ?? [], titleOf);
  const removing = removingIdOf(pending, failed);
  const steady = useHeldRow(pending, (id) => manifests.some((manifest) => manifest.id === id));
  const pinned = pinnedRowOf(pending, steady.held);
  const busyId = heldIdOf(pending, steady.held);
  const scene = marketSceneOf({
    manifests,
    installable,
    capabilities,
    updates,
    installed,
    refusals,
    names,
    defaults,
    changed,
    held: heldPlugins,
    pinnedId: pinned?.id ?? null,
    removingId: removing,
    pluginList,
    ...(self === undefined ? {} : { self }),
  });
  return {
    names,
    effective: scene.effective,
    rows: scene.rows,
    shared: scene.shared,
    installedList: scene.installedList,
    unitUsable: scene.unitUsable,
    steady,
    pinned,
    removing,
    busyId,
  };
}
