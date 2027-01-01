import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  MarketIndex,
  MarketIndexEntry,
  MarketPublishDestination,
  MarketSourceConfig,
  PublishSource,
  PublishSourceProblem,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import {
  highestVersionOf,
  nextPublishVersionOf,
  publishVersionOf,
  type PublishVersionDecision,
} from '@dsh-workbench/shared/host-internal/runtime';
import {
  marketArtifactRoot,
  marketSourceOf,
  publishableSourcesOf,
  publishedEntryOf,
  readPublishedMarket,
} from '@dsh-workbench/shared/host-internal/supply';
import { modulesIn, readDesignOfModule } from '../diy/diy-modules';
import { readMarketSourcesConfig, type MarketSourcesConfigSnapshot } from '../market/market-sources-config';
import { marketIndexDirIn, marketSourcePathsOf } from '../market/market-source-cache';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';

const ARTIFACTS = ['dist', 'client.js', 'cordis.patch.yml', 'README.md', 'CHANGELOG.md', 'package.json'];

export interface PublishedMarketFacts {
  readonly indexPath: string;
  readonly index: MarketIndex | undefined;
  readonly entry: MarketIndexEntry | undefined;
  readonly latestPublished: string | undefined;
  readonly nextVersion: string | undefined;
}

export interface PublishVersionFacts {
  readonly localVersion: string;
  readonly latestPublished: string | undefined;
  readonly nextVersion: string | undefined;
  readonly asked: string;
  readonly decision: PublishVersionDecision | undefined;
  readonly target: string;
  readonly expected: string | undefined;
}

export interface PublishVersionAsk {
  readonly localVersion: string;
  readonly latestPublished?: string | undefined;
  readonly nextVersion?: string | undefined;
  readonly asked: string;
}

export interface PublishMarketReadiness {
  readonly scope: boolean;
  readonly source: MarketSourceConfig | undefined;
  readonly published: PublishedMarketFacts | undefined;
  readonly destination: MarketPublishDestination | undefined;
  readonly index: MarketIndex | undefined;
  readonly sources: readonly PublishSource[] | undefined;
  readonly unreadable: boolean;
  readonly sourceProblem: PublishSourceProblem | undefined;
}

export interface PublishReadinessDeps {
  readonly readFile?: ((file: string) => string | undefined) | undefined;
  readonly fileExists?: ((file: string) => boolean) | undefined;
  readonly modulesOf?: ((root: string) => readonly { readonly unit: string; readonly dir: string }[]) | undefined;
  readonly designOf?: ((dir: string) => unknown) | undefined;
  readonly sourcesOf?: (() => MarketSourcesConfigSnapshot) | undefined;
  readonly marketOf?:
    | ((source: MarketSourceConfig) => { readonly indexPath: string; readonly index: MarketIndex | undefined })
    | undefined;
  readonly workbenchRoot?: (() => string) | undefined;
}

export interface ResolvedDeps {
  readonly readFile: (file: string) => string | undefined;
  readonly fileExists: (file: string) => boolean;
  readonly modulesOf: (root: string) => readonly { readonly unit: string; readonly dir: string }[];
  readonly designOf: (dir: string) => unknown;
  readonly sourcesOf: () => MarketSourcesConfigSnapshot;
  readonly marketOf: (source: MarketSourceConfig) => {
    readonly indexPath: string;
    readonly index: MarketIndex | undefined;
  };
}

interface MarketDestination {
  readonly destination: MarketPublishDestination;
  readonly index?: MarketIndex;
}

function sourceMarketOf(source: MarketSourceConfig, root: string): {
  readonly indexPath: string;
  readonly index: MarketIndex | undefined;
} {
  const worktree = marketSourcePathsOf(root, source).worktree;
  try {
    const published = readPublishedMarket({ worktree, sourcePath: source.path });
    return { indexPath: published.indexPath, index: published.index };
  } catch (error) {
    console.warn(logLineOf('本地市场索引读不出来，按未发布处理'), error);
    return { indexPath: marketIndexDirIn(source), index: undefined };
  }
}

export function resolveDeps(deps: PublishReadinessDeps): ResolvedDeps {
  const rootOf = deps.workbenchRoot ?? workbenchRoot;
  return {
    readFile:
      deps.readFile ??
      ((file) => {
        if (!existsSync(file)) return undefined;
        try {
          return readFileSync(file, 'utf8');
        } catch (error) {
          console.warn(logLineOf('发布就绪：清单文件读不出来'), file, error);
          return undefined;
        }
      }),
    fileExists: deps.fileExists ?? existsSync,
    modulesOf: deps.modulesOf ?? ((root) => modulesIn(root)),
    designOf: deps.designOf ?? readDesignOfModule,
    sourcesOf: deps.sourcesOf ?? (() => readMarketSourcesConfig({ root: rootOf() })),
    marketOf: deps.marketOf ?? ((source) => sourceMarketOf(source, rootOf())),
  };
}

export function gitSourceFrom(
  snapshot: MarketSourcesConfigSnapshot,
  id: string,
): MarketSourceConfig | undefined {
  const source = marketSourceOf(snapshot.payload, id);
  if (source === undefined) return undefined;
  return publishableSourcesOf(snapshot.payload).some((one) => one.id === source.id) ? source : undefined;
}

export function selectedGitSource(snapshot: MarketSourcesConfigSnapshot): MarketSourceConfig | undefined {
  return gitSourceFrom(snapshot, '');
}

export function publishSourcesOf(
  snapshot: MarketSourcesConfigSnapshot,
): readonly PublishSource[] | undefined {
  const rows = snapshot.payload.sources
    .filter((one) => one.kind === 'git')
    .map((one) => ({
      id: one.id,
      label: one.label,
      url: one.url,
      policy: one.policy ?? 'catalog-only',
      selected: one.id === snapshot.payload.selected,
    }));
  return rows.length === 0 ? undefined : rows;
}

export function sourceProblemOf(
  snapshot: MarketSourcesConfigSnapshot,
  id: string,
): PublishSourceProblem | undefined {
  if (id === '') return undefined;
  const publishable = publishableSourcesOf(snapshot.payload);
  const found = marketSourceOf(snapshot.payload, id);
  if (found !== undefined && publishable.some((one) => one.id === found.id)) return undefined;
  return {
    id,
    reason: found === undefined ? 'missing' : 'read-only',
    known: publishable.map((one) => one.id),
  };
}

export function publishedMarketOf(
  source: MarketSourceConfig,
  name: string,
  version: string,
  marketOf: ResolvedDeps['marketOf'],
): PublishedMarketFacts {
  const { indexPath, index } = marketOf(source);
  const entry = publishedEntryOf(index, name);
  const publishedVersions = entry?.versions.map((one) => one.version);
  return {
    indexPath,
    index,
    entry,
    latestPublished: highestVersionOf(publishedVersions ?? []),
    nextVersion:
      publishedVersions === undefined
        ? undefined
        : nextPublishVersionOf({ local: version, published: publishedVersions }),
  };
}

export function marketDestinationOf(
  dir: string,
  name: string,
  source: MarketSourceConfig,
  published: PublishedMarketFacts,
  fileExists: (file: string) => boolean,
): MarketDestination | undefined {
  const { indexPath, index, latestPublished, nextVersion } = published;
  return {
    destination: {
      sourceId: source.id,
      url: source.url,
      ...(source.ref === undefined ? {} : { ref: source.ref }),
      indexPath,
      artifactPath: marketArtifactRoot(name),
      files: ARTIFACTS.filter((one) => fileExists(join(dir, one))),
      ...(nextVersion === undefined ? {} : { nextVersion }),
      ...(latestPublished === undefined ? {} : { latestPublished }),
    },
    ...(index === undefined ? {} : { index }),
  };
}

export function publishVersionFactsOf(ask: PublishVersionAsk): PublishVersionFacts {
  const asked = ask.asked.trim();
  const decision =
    asked === ''
      ? undefined
      : publishVersionOf({
          local: ask.localVersion,
          ...(ask.latestPublished === undefined ? {} : { latestPublished: ask.latestPublished }),
          asked,
        });
  const target =
    asked === ''
      ? (ask.nextVersion ?? ask.localVersion)
      : decision?.kind === 'resolved'
        ? decision.version
        : decision?.kind === 'invalid' && decision.source === 'bump'
          ? ask.localVersion
          : asked;
  const expected =
    asked === ''
      ? undefined
      : decision?.kind === 'resolved'
        ? decision.version
        : decision?.kind === 'invalid' && decision.source === 'bump'
          ? undefined
          : asked;
  return {
    localVersion: ask.localVersion,
    latestPublished: ask.latestPublished,
    nextVersion: ask.nextVersion,
    asked,
    decision,
    target,
    expected,
  };
}
