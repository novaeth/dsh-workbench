import type { MarketIndex, PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { claimOf, marketArtifactRoot } from '@dsh-workbench/shared/host-internal/supply';
import { publishReadinessOf } from '../publish/publish-readiness';

const EMPTY_INDEX: MarketIndex = { format: 1, plugins: [] };

export function publishPreviewOf(
  root: string | null | undefined,
  unit: string,
  options: {
    readonly version?: string | undefined;
    readonly author?: string | undefined;
    readonly changelog?: string | undefined;
    readonly changelogType?: string | undefined;
    readonly target?: string | undefined;
    readonly source?: string | undefined;
  } = {},
): PublishPreview | null {
  if (root === null || root === undefined || unit === '') return null;
  const readiness = publishReadinessOf({ root, unit, ...options });
  if (readiness === null) return null;
  const destination = readiness.market.destination;
  const claim =
    destination === undefined
      ? undefined
      : claimOf(readiness.market.index ?? EMPTY_INDEX, {
          name: readiness.name,
          publisher: readiness.author,
          unit: readiness.unit,
          artifactPath: marketArtifactRoot(readiness.name),
        });
  const latestPublished = readiness.version.latestPublished;
  const nextVersion = readiness.version.nextVersion;
  return {
    name: readiness.name,
    version: readiness.version.localVersion,
    ...(latestPublished === undefined ? {} : { latestPublished }),
    ...(nextVersion === undefined ? {} : { nextVersion }),
    ...(readiness.author === '' ? {} : { author: readiness.author }),
    ...(readiness.labels.length === 0 ? {} : { labels: readiness.labels }),
    ...(readiness.category === '' ? {} : { category: readiness.category }),
    ...(readiness.categories === undefined ? {} : { categories: readiness.categories }),
    ...(readiness.registry === undefined ? {} : { registry: readiness.registry }),
    ...(destination === undefined ? {} : { market: destination }),
    ...(readiness.version.asked === '' ? {} : { targetVersion: readiness.version.target }),
    ...(readiness.market.sources === undefined ? {} : { sources: readiness.market.sources }),
    ...(readiness.market.unreadable ? { sourcesProblem: 'unreadable' as const } : {}),
    ...(readiness.market.sourceProblem === undefined
      ? {}
      : { sourceProblem: readiness.market.sourceProblem }),
    ...(readiness.acceptance === undefined ? {} : { acceptance: readiness.acceptance }),
    ...(claim === undefined ? {} : { claim }),
    changelog: readiness.changelog,
  };
}
