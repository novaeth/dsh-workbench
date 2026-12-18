import type { UnitManifest } from '@dsh-workbench/shared';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import type { InstalledWorkbenchModule } from '../../rightbar/market-rows/market-installed-rows';
import type { MarketNameMap } from '../../rightbar/market-rows/market-names';
import type { MarketRow, ModuleUpdateMap, SharedRow } from '../../rightbar/market-rows/market-rows';
import {
  installedIdSet,
  installedRows,
  liveManifests,
  marketCatalog,
  marketRows,
  refusalRows,
  sharedRows,
} from '../../rightbar/market-rows/market-rows';

export interface MarketRefusal {
  readonly unit: string;
  readonly pkg?: string | undefined;
  readonly kind?: string | undefined;
  readonly reasons: readonly string[];
}

export interface MarketSceneInput {
  readonly manifests: readonly UnitManifest[];
  readonly installable?: ReadonlySet<string> | null | undefined;
  readonly capabilities: CapabilityMap | null;
  readonly updates?: ModuleUpdateMap | undefined;
  readonly installed?: readonly InstalledWorkbenchModule[] | undefined;
  readonly refusals?: readonly MarketRefusal[] | undefined;
  readonly names?: MarketNameMap | undefined;
  readonly defaults?: readonly string[] | undefined;
  readonly changed?: Readonly<Record<string, number>> | undefined;
  readonly held?: ReadonlySet<string> | undefined;
  readonly pinnedId?: string | null | undefined;
  readonly removingId?: string | null | undefined;
}

export interface MarketSceneRows {
  readonly catalog: readonly UnitManifest[];
  readonly effective: CapabilityMap | null;
  readonly rows: readonly MarketRow[];
  readonly shared: readonly SharedRow[];
  readonly installedList: readonly MarketRow[];
  readonly listedIds: ReadonlySet<string>;
}

export function marketSceneRowsOf(input: MarketSceneInput): MarketSceneRows {
  const { manifests, capabilities } = input;
  const byDefault = new Set(input.defaults ?? []);
  const changed = input.changed ?? {};
  const held = input.held ?? new Set<string>();
  const marketable = marketCatalog(manifests, input.installable);
  const source = liveManifests(marketable, capabilities, installedIdSet(input.installed));
  const rows = marketRows(source, capabilities, input.updates ?? {}, byDefault, changed, held);
  const shared = sharedRows(source, capabilities);
  const listedIds = new Set(rows.map((row) => row.id));
  const pinnedId = input.pinnedId ?? null;
  const removingId = input.removingId ?? null;
  const installedList = installedRows(
    (input.installed ?? []).filter(
      (module) => module.unit !== pinnedId && (removingId === null || module.unit !== removingId),
    ),
    manifests,
    listedIds,
    input.names,
    byDefault,
    changed,
    capabilities,
  );
  return {
    catalog: manifests,
    effective: capabilities,
    rows,
    shared,
    installedList: [
      ...installedList,
      ...refusalRows(
        input.refusals ?? [],
        new Set([...listedIds, ...installedList.map((row) => row.id)]),
      ),
    ],
    listedIds,
  };
}
