import type { PublishAcceptance, PublishChangelog } from '@dsh-workbench/shared/contract/protocol/market-index';
import { authorTextOf, categoryOfManifest, labelsOfManifest, marketEntryLabels } from '@dsh-workbench/shared/host-internal/supply';
import { acceptanceOf, changelogOf } from './publish-gaps';
import { moduleManifestOf } from './publish-identity';
import {
  gitSourceFrom,
  marketDestinationOf,
  publishSourcesOf,
  publishVersionFactsOf,
  publishedMarketOf,
  resolveDeps,
  sourceProblemOf,
  type PublishMarketReadiness,
  type PublishReadinessDeps,
  type PublishVersionFacts,
} from './publish-version';

export type {
  PublishMarketReadiness,
  PublishReadinessDeps,
  PublishVersionFacts,
} from './publish-version';

export interface PublishReadiness {
  readonly unit: string;
  readonly dir: string;
  readonly name: string;
  readonly manifest: Readonly<Record<string, unknown>>;
  readonly registry: string | undefined;
  readonly labels: readonly string[];
  readonly category: string;
  readonly categories: readonly string[] | undefined;
  readonly author: string;
  readonly acceptance: PublishAcceptance | undefined;
  readonly changelog: PublishChangelog;
  readonly version: PublishVersionFacts;
  readonly market: PublishMarketReadiness;
}

export interface PublishReadinessAsk {
  readonly root: string | null | undefined;
  readonly unit: string;
  readonly version?: string | undefined;
  readonly author?: string | undefined;
  readonly changelog?: string | undefined;
  readonly changelogType?: string | undefined;
  readonly target?: string | undefined;
  readonly source?: string | undefined;
}

export function publishReadinessOf(
  ask: PublishReadinessAsk,
  deps: PublishReadinessDeps = {},
): PublishReadiness | null {
  const root = ask.root;
  if (root === null || root === undefined || ask.unit === '') return null;
  const resolved = resolveDeps(deps);
  const found = moduleManifestOf(root, ask.unit, resolved);
  if (found === null) return null;
  const record = found.record;
  const name = typeof record['name'] === 'string' ? record['name'] : '';
  const version = typeof record['version'] === 'string' ? record['version'] : '';
  if (name === '' || version === '') return null;
  const publishConfig = record['publishConfig'];
  const registry =
    typeof publishConfig === 'object' && publishConfig !== null
      ? (publishConfig as Record<string, unknown>)['registry']
      : undefined;
  const askedTarget = (ask.target ?? '').trim();
  const askedSource = (ask.source ?? '').trim();
  const snapshot = resolved.sourcesOf();
  const marketScope = askedTarget === '' || askedTarget === 'market';
  const marketSource = marketScope ? gitSourceFrom(snapshot, askedSource) : undefined;
  const versionSource = marketScope ? marketSource : gitSourceFrom(snapshot, '');
  const published =
    versionSource === undefined
      ? undefined
      : publishedMarketOf(versionSource, name, version, resolved.marketOf);
  const destination =
    marketSource === undefined || published === undefined
      ? undefined
      : marketDestinationOf(found.dir, name, marketSource, published, resolved.fileExists);
  const latestPublished = published?.latestPublished;
  const nextVersion = published?.nextVersion;
  const entry = destination === undefined ? undefined : published?.entry;
  const declaredLabels = labelsOfManifest(record);
  const labels = declaredLabels.length > 0 || entry === undefined ? declaredLabels : marketEntryLabels(entry);
  const declaredCategory = categoryOfManifest(record);
  const category =
    declaredCategory !== '' || entry === undefined ? declaredCategory : (entry.metadata?.category ?? '');
  const categories =
    destination?.index === undefined
      ? undefined
      : [
          ...new Set(
            destination.index.plugins.flatMap((one) => {
              const value = one.metadata?.category;
              return value === undefined || value === '' ? [] : [value];
            }),
          ),
        ].sort((left, right) => left.localeCompare(right, 'zh'));
  const askedVersion = (ask.version ?? '').trim();
  const versionFacts = publishVersionFactsOf({
    localVersion: version,
    ...(latestPublished === undefined ? {} : { latestPublished }),
    ...(nextVersion === undefined ? {} : { nextVersion }),
    asked: askedVersion,
  });
  const askedAuthor = (ask.author ?? '').trim();
  const author = askedAuthor === '' ? authorTextOf(record) : askedAuthor;
  const sources = marketScope ? publishSourcesOf(snapshot) : undefined;
  const sourceProblem = marketScope ? sourceProblemOf(snapshot, askedSource) : undefined;
  const acceptance = acceptanceOf(found.dir, resolved.designOf);
  return {
    unit: ask.unit,
    dir: found.dir,
    name,
    manifest: record,
    registry: typeof registry === 'string' && registry !== '' ? registry : undefined,
    labels,
    category,
    categories,
    author,
    acceptance,
    changelog: changelogOf(found.dir, versionFacts.target, (ask.changelog ?? '').trim(), ask.changelogType, resolved.readFile),
    version: versionFacts,
    market: {
      scope: marketScope,
      source: marketSource,
      published,
      destination: destination?.destination,
      index: destination === undefined ? undefined : destination.index,
      sources,
      unreadable: marketScope && !snapshot.readable,
      sourceProblem,
    },
  };
}
