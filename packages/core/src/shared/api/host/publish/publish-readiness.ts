import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type {
  MarketIndex,
  MarketIndexEntry,
  MarketPublishDestination,
  MarketSourceConfig,
  PublishAcceptance,
  PublishChangelog,
  PublishSource,
  PublishSourceProblem,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { uniqueTrimmedStringsOf } from '@dsh-workbench/shared/host-internal/base';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import {
  CHANGELOG_FILE,
  CHANGELOG_KINDS,
  changelogDate,
  changelogHasEntry,
  changelogSectionOf,
  highestVersionOf,
  nextPublishVersionOf,
  planChangelog,
  publishVersionOf,
} from '@dsh-workbench/shared/host-internal/runtime';
import {
  marketArtifactRoot,
  marketEntryLabels,
  marketSourceOf,
  publishedEntryOf,
  publishableSourcesOf,
  readPublishedMarket,
} from '@dsh-workbench/shared/host-internal/supply';
import type { ChangelogKind, PublishVersionDecision } from '@dsh-workbench/shared/host-internal/runtime';
import type { GitRunner } from '../git/git-process';
import { runGitProcess } from '../git/git-process';
import { modulesIn, readDesignOfModule } from '../diy/diy-modules';
import { readMarketSourcesConfig, type MarketSourcesConfigSnapshot } from '../market/market-sources-config';
import { marketIndexDirIn, marketSourcePathsOf } from '../market/market-source-cache';
import { authorOf } from '../module/package-author';

const ARTIFACTS = ['dist', 'client.js', 'cordis.patch.yml', 'README.md', 'CHANGELOG.md', 'package.json'];

export interface PublishModuleFact {
  readonly dir: string;
  readonly name: string;
  readonly author: string;
}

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

export type PublishAcceptanceState = 'missing' | 'empty' | 'incomplete';

export type PublishGap =
  | { readonly kind: 'gate' }
  | { readonly kind: 'category' }
  | { readonly kind: 'changelog'; readonly version: string }
  | {
      readonly kind: 'acceptance';
      readonly state: PublishAcceptanceState;
      readonly checked: number;
      readonly total: number;
    };

export interface PublishGapFacts {
  readonly target: string;
  readonly gatesOn: boolean;
  readonly category?: string | undefined;
  readonly changelog?: PublishChangelog | undefined;
  readonly acceptance?: PublishAcceptance | undefined;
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

interface ResolvedDeps {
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

function sourceMarketOf(source: MarketSourceConfig, root: string): {
  readonly indexPath: string;
  readonly index: MarketIndex | undefined;
} {
  const worktree = marketSourcePathsOf(root, source).worktree;
  try {
    const published = readPublishedMarket({ worktree, sourcePath: source.path });
    return { indexPath: published.indexPath, index: published.index };
  } catch (error) {
    console.warn('[dsh-workbench] 本地市场索引读不出来，按未发布处理', error);
    return { indexPath: marketIndexDirIn(source), index: undefined };
  }
}

function resolveDeps(deps: PublishReadinessDeps): ResolvedDeps {
  const rootOf = deps.workbenchRoot ?? workbenchRoot;
  return {
    readFile:
      deps.readFile ??
      ((file) => {
        try {
          return readFileSync(file, 'utf8');
        } catch {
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

function gitSourceFrom(snapshot: MarketSourcesConfigSnapshot, id: string): MarketSourceConfig | undefined {
  const source = marketSourceOf(snapshot.payload, id);
  if (source === undefined) return undefined;
  return publishableSourcesOf(snapshot.payload).some((one) => one.id === source.id) ? source : undefined;
}

function selectedGitSource(snapshot: MarketSourcesConfigSnapshot): MarketSourceConfig | undefined {
  return gitSourceFrom(snapshot, '');
}

function publishSourcesOf(snapshot: MarketSourcesConfigSnapshot): readonly PublishSource[] | undefined {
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

function sourceProblemOf(snapshot: MarketSourcesConfigSnapshot, id: string): PublishSourceProblem | undefined {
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

function publishedMarketOf(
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

interface MarketDestination {
  readonly destination: MarketPublishDestination;
  readonly index?: MarketIndex;
}

function marketDestinationOf(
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

function acceptanceOf(dir: string, designOf: (dir: string) => unknown): PublishAcceptance | undefined {
  const design = designOf(dir);
  if (typeof design !== 'object' || design === null) return undefined;
  const record = design as Record<string, unknown>;
  const rows = Array.isArray(record['acceptance']) ? record['acceptance'] : [];
  const checked = rows.filter(
    (one) => typeof one === 'object' && one !== null && (one as Record<string, unknown>)['checked'] === true,
  ).length;
  const acceptedAt = typeof record['acceptedAt'] === 'string' ? record['acceptedAt'] : undefined;
  return { checked, total: rows.length, ...(acceptedAt === undefined ? {} : { acceptedAt }) };
}

function moduleManifestOf(
  root: string,
  unit: string,
  resolved: ReturnType<typeof resolveDeps>,
): { readonly dir: string; readonly record: Record<string, unknown> } | null {
  const found = resolved.modulesOf(root).find((one) => one.unit === unit);
  if (found === undefined) return null;
  const raw = resolved.readFile(join(found.dir, 'package.json'));
  if (raw === undefined) return null;
  let manifest: unknown;
  try {
    manifest = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof manifest !== 'object' || manifest === null) return null;
  return { dir: found.dir, record: manifest as Record<string, unknown> };
}

export function moduleFactOf(
  root: string | null | undefined,
  unit: string,
  deps: PublishReadinessDeps = {},
): PublishModuleFact | null {
  if (root === null || root === undefined || unit === '') return null;
  const resolved = resolveDeps(deps);
  const found = moduleManifestOf(root, unit, resolved);
  if (found === null) return null;
  return {
    dir: found.dir,
    name: typeof found.record['name'] === 'string' ? found.record['name'].trim() : '',
    author: authorOf(found.record),
  };
}

function siblingAuthorOf(root: string, unit: string, deps: PublishReadinessDeps): string | undefined {
  const resolved = resolveDeps(deps);
  const authors = new Set<string>();
  for (const module of resolved.modulesOf(root)) {
    if (module.unit === unit) continue;
    const raw = resolved.readFile(join(module.dir, 'package.json'));
    if (raw === undefined) continue;
    try {
      const manifest: unknown = JSON.parse(raw);
      if (typeof manifest !== 'object' || manifest === null) continue;
      const author = authorOf(manifest as Record<string, unknown>);
      if (author !== '') authors.add(author);
    } catch {
      continue;
    }
  }
  return authors.size === 1 ? [...authors][0] : undefined;
}

export async function localGitIdentityOf(
  dir: string,
  runGit: GitRunner = runGitProcess,
): Promise<string | undefined> {
  const read = async (args: readonly string[]): Promise<string> => {
    try {
      const result = await runGit(args, { cwd: dir });
      return result.exitCode === 0 ? result.stdout.trim() : '';
    } catch {
      return '';
    }
  };
  const name = await read(['config', 'user.name']);
  if (name === '') return undefined;
  const email = await read(['config', 'user.email']);
  return email === '' ? name : `${name} <${email}>`;
}

export async function lastCommitAuthorOf(
  dir: string,
  runGit: GitRunner = runGitProcess,
): Promise<string | undefined> {
  try {
    const result = await runGit(['log', '-1', '--format=%an <%ae>'], { cwd: dir });
    const author = result.exitCode === 0 ? result.stdout.trim() : '';
    return author === '' ? undefined : author;
  } catch {
    return undefined;
  }
}

export async function inferredAuthorOf(
  root: string | null | undefined,
  unit: string,
  runGit: GitRunner = runGitProcess,
  deps: PublishReadinessDeps = {},
): Promise<string | undefined> {
  const resolved = resolveDeps(deps);
  const fact = moduleFactOf(root, unit, deps);
  if (fact === null) return undefined;
  if (fact.author !== '') return fact.author;
  const source = selectedGitSource(resolved.sourcesOf());
  if (source !== undefined && fact.name !== '') {
    const published = publishedEntryOf(resolved.marketOf(source).index, fact.name)?.author ?? '';
    if (published !== '') return published;
  }
  const sibling = root === null || root === undefined ? undefined : siblingAuthorOf(root, unit, deps);
  if (sibling !== undefined) return sibling;
  const local = await localGitIdentityOf(fact.dir, runGit);
  if (local !== undefined) return local;
  return lastCommitAuthorOf(fact.dir, runGit);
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

export function publishGapsOf(facts: PublishGapFacts): readonly PublishGap[] {
  const gaps: PublishGap[] = [];
  if (facts.gatesOn) gaps.push({ kind: 'gate' });
  if (facts.target === 'market' && (facts.category ?? '') === '') gaps.push({ kind: 'category' });
  if (facts.changelog?.missing === true) gaps.push({ kind: 'changelog', version: facts.changelog.version });
  const acceptance = facts.acceptance;
  if (acceptance === undefined) {
    gaps.push({ kind: 'acceptance', state: 'missing', checked: 0, total: 0 });
  } else if (acceptance.total === 0) {
    gaps.push({ kind: 'acceptance', state: 'empty', checked: acceptance.checked, total: acceptance.total });
  } else if (acceptance.checked < acceptance.total) {
    gaps.push({
      kind: 'acceptance',
      state: 'incomplete',
      checked: acceptance.checked,
      total: acceptance.total,
    });
  }
  return gaps;
}

function marketBlockOf(record: Record<string, unknown>): Record<string, unknown> | undefined {
  const dsh = record['dsh'];
  const workbench = dsh !== null && typeof dsh === 'object' ? (dsh as Record<string, unknown>)['workbench'] : undefined;
  const market =
    workbench !== null && typeof workbench === 'object'
      ? (workbench as Record<string, unknown>)['market']
      : undefined;
  return market !== null && typeof market === 'object' ? (market as Record<string, unknown>) : undefined;
}

function categoryOfManifest(record: Record<string, unknown>): string {
  const category = marketBlockOf(record)?.['category'];
  return typeof category === 'string' ? category.trim() : '';
}

function labelsOfManifest(record: Record<string, unknown>): readonly string[] {
  return uniqueTrimmedStringsOf(marketBlockOf(record)?.['labels']);
}

function kindOf(given: string | undefined): ChangelogKind {
  const wanted = (given ?? '').trim();
  return (CHANGELOG_KINDS as readonly string[]).includes(wanted) ? (wanted as ChangelogKind) : 'changed';
}

function changelogOf(
  dir: string,
  version: string,
  note: string,
  kind: ChangelogKind,
  readFile: (file: string) => string | undefined,
): PublishChangelog {
  const text = readFile(join(dir, CHANGELOG_FILE));
  if (note !== '') {
    const plan = planChangelog(text ?? '', { version, kind, note, date: changelogDate() });
    if (plan !== undefined) {
      return {
        version: plan.version,
        text: plan.section,
        ...(plan.action === 'written' ? { pending: true } : {}),
      };
    }
  }
  if (text === undefined || !changelogHasEntry(text, version)) return { version, missing: true };
  return { version, text: changelogSectionOf(text, version) ?? '' };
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
    declaredCategory !== '' || entry === undefined
      ? declaredCategory
      : (entry.metadata?.category ?? '');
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
  const author = askedAuthor === '' ? authorOf(record) : askedAuthor;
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
    changelog: changelogOf(found.dir, versionFacts.target, (ask.changelog ?? '').trim(), kindOf(ask.changelogType), resolved.readFile),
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
