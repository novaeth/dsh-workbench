import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { ModuleVersion, WorkbenchSelfUpdate, WorkbenchVersion } from '@/kernel/contract/bundle-install';
import { marketRows, marketUpdatesOf } from '../rightbar/market-rows';
import type { MarketRow } from '../rightbar/market-row-types';
import { workbenchRow } from '../rightbar/market-workbench-row';

export interface EntryVersionFeed {
  readonly modules: readonly ModuleVersion[] | null;
  readonly workbench: WorkbenchVersion | null;
  readonly selfUpdate: WorkbenchSelfUpdate | null;
}

function versionsOf(
  facts: MarketSnapshotFacts | undefined,
  feed: EntryVersionFeed,
): readonly ModuleVersion[] | null {
  if (feed.modules !== null && feed.modules.length > 0) return feed.modules;
  return facts?.versions ?? null;
}

function extraManifestsOf(
  manifests: readonly UnitManifest[],
  versions: readonly ModuleVersion[] | null,
): readonly UnitManifest[] {
  if (versions === null) return [];
  const known = new Set(manifests.map((manifest) => manifest.id));
  return versions
    .filter((version) => !known.has(version.unit))
    .map((version) => ({
      id: version.unit,
      titleKey: version.unit,
      card: { order: 0 },
      tools: [],
      host: { inject: [] },
    }));
}

export function entryRowsOf(
  manifests: readonly UnitManifest[],
  facts: MarketSnapshotFacts | undefined,
  feed: EntryVersionFeed,
): readonly MarketRow[] {
  if (facts === undefined) return [];
  const versions = versionsOf(facts, feed);
  const rows = marketRows(
    [...manifests, ...extraManifestsOf(manifests, versions)],
    facts.capabilities,
    marketUpdatesOf(versions),
  );
  const self = workbenchRow(
    feed.workbench ?? facts.workbenchVersion ?? null,
    feed.selfUpdate ?? facts.selfUpdate ?? null,
    null,
  );
  return self === undefined ? rows : [self, ...rows];
}
