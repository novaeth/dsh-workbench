import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type {
  MarketIndex,
  MarketIndexEntry,
  MarketPublishDestination,
  MarketSourceConfig,
  PublishAcceptance,
  PublishChangelog,
  PublishPreview,
  PublishSource,
  PublishSourceProblem,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { MARKET_INDEX_DIR } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  CHANGELOG_FILE,
  assembleMarketIndex,
  compareVersions,
  CHANGELOG_KINDS,
  changelogDate,
  changelogHasEntry,
  changelogSectionOf,
  claimOf,
  collectMarketEntryFiles,
  marketArtifactRoot,
  marketEntryLabels,
  marketSourceKey,
  parseMarketIndexJson,
  parseSourceConfig,
  planChangelog,
  workbenchRoot,
} from '@dsh-workbench/shared/host';
import type { ChangelogKind } from '@dsh-workbench/shared/host';
import type { GitRunner } from '../git/git-process';
import { runGitProcess } from '../git/git-process';
import { modulesIn, readDesignOfModule } from '../diy/diy-modules';
import { authorOf } from '../module/package-author';

const ARTIFACTS = ['dist', 'client.js', 'cordis.patch.yml', 'README.md', 'CHANGELOG.md', 'package.json'];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)/;

interface SourcesSnapshot {
  readonly sources: readonly MarketSourceConfig[];
  readonly selected: string;
  readonly readable: boolean;
}

function sourcesSnapshotOf(): SourcesSnapshot {
  const file = join(workbenchRoot(), 'market-index', 'sources.json');
  if (!existsSync(file)) return { sources: [], selected: '', readable: true };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { sources: [], selected: '', readable: false };
  }
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(record['sources']) ? record['sources'] : [];
  const sources = list
    .map((item) => parseSourceConfig(item))
    .flatMap((parsed) => (parsed.ok ? [parsed.source] : []));
  return {
    sources,
    selected: typeof record['selected'] === 'string' ? record['selected'] : '',
    readable: true,
  };
}

function publishableOf(source: MarketSourceConfig): boolean {
  return source.kind === 'git' && source.policy === 'artifacts-in-repo';
}

function gitSourceFrom(snapshot: SourcesSnapshot, id: string): MarketSourceConfig | undefined {
  const wanted = id === '' ? snapshot.selected : id;
  if (wanted === '') return undefined;
  const found = snapshot.sources.find((one) => one.id === wanted);
  return found === undefined || !publishableOf(found) ? undefined : found;
}

function selectedGitSource(snapshot: SourcesSnapshot = sourcesSnapshotOf()): MarketSourceConfig | undefined {
  return gitSourceFrom(snapshot, '');
}

function sourcesOf(snapshot: SourcesSnapshot): readonly PublishSource[] | undefined {
  const rows = snapshot.sources
    .filter((one) => one.kind === 'git')
    .map((one) => ({
      id: one.id,
      label: one.label,
      url: one.url,
      policy: one.policy ?? 'catalog-only',
      selected: one.id === snapshot.selected,
    }));
  return rows.length === 0 ? undefined : rows;
}

function sourceProblemOf(snapshot: SourcesSnapshot, id: string): PublishSourceProblem | undefined {
  if (id === '' || gitSourceFrom(snapshot, id) !== undefined) return undefined;
  const found = snapshot.sources.find((one) => one.id === id);
  return {
    id,
    reason: found === undefined ? 'missing' : 'read-only',
    known: snapshot.sources.filter(publishableOf).map((one) => one.id),
  };
}

const EMPTY_INDEX: MarketIndex = { format: 1, plugins: [] };

function publishedIndexOf(source: MarketSourceConfig): MarketIndex | undefined {
  const root = join(workbenchRoot(), 'market-index', marketSourceKey(source), 'worktree');
  try {
    const files = collectMarketEntryFiles(join(root, source.path ?? MARKET_INDEX_DIR));
    if (files.length > 0) {
      const assembled = assembleMarketIndex(files);
      return assembled.ok ? assembled.index : undefined;
    }
    const legacy = join(root, 'market.json');
    if (!existsSync(legacy)) return undefined;
    const parsed = parseMarketIndexJson(readFileSync(legacy, 'utf8'));
    return parsed.ok ? parsed.index : undefined;
  } catch {
    return undefined;
  }
}

function publishedEntryOf(index: MarketIndex | undefined, name: string): MarketIndexEntry | undefined {
  return index?.plugins.find((one) => one.name === name);
}

function bumped(version: string, kind: string): string {
  const match = SEMVER.exec(version);
  if (match === null) return version;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function highestOf(version: string, published: readonly string[]): string {
  return published.reduce((highest, one) => {
    const order = compareVersions(one, highest);
    return order !== undefined && order > 0 ? one : highest;
  }, version);
}

function nextVersionOf(version: string, published: readonly string[] | undefined): string | undefined {
  if (published === undefined) return undefined;
  const exists = (one: string): boolean => published.includes(one);
  const base = highestOf(version, published);
  if (!exists(base)) return base;
  for (const kind of ['patch', 'minor', 'major'] as const) {
    const candidate = bumped(base, kind);
    if (!exists(candidate)) return candidate;
  }
  return undefined;
}

interface MarketPreview {
  readonly market: MarketPublishDestination;
  readonly index?: MarketIndex;
}

function marketOf(
  dir: string,
  name: string,
  version: string,
  source: MarketSourceConfig,
): MarketPreview | undefined {
  const index = publishedIndexOf(source);
  const entry = publishedEntryOf(index, name);
  const nextVersion = nextVersionOf(
    version,
    entry?.versions.map((one) => one.version),
  );
  return {
    market: {
      sourceId: source.id,
      url: source.url,
      ...(source.ref === undefined ? {} : { ref: source.ref }),
      indexPath: source.path ?? MARKET_INDEX_DIR,
      artifactPath: marketArtifactRoot(name),
      files: ARTIFACTS.filter((one) => existsSync(join(dir, one))),
      ...(nextVersion === undefined ? {} : { nextVersion }),
    },
    ...(index === undefined ? {} : { index }),
  };
}

function acceptanceOf(dir: string): PublishAcceptance | undefined {
  const design = readDesignOfModule(dir);
  if (typeof design !== 'object' || design === null) return undefined;
  const record = design as Record<string, unknown>;
  const rows = Array.isArray(record['acceptance']) ? record['acceptance'] : [];
  const checked = rows.filter(
    (one) => typeof one === 'object' && one !== null && (one as Record<string, unknown>)['checked'] === true,
  ).length;
  const acceptedAt = typeof record['acceptedAt'] === 'string' ? record['acceptedAt'] : undefined;
  return { checked, total: rows.length, ...(acceptedAt === undefined ? {} : { acceptedAt }) };
}

export interface PublishModuleFact {
  readonly dir: string;
  readonly name: string;
  readonly author: string;
}

export function moduleFactOf(root: string | null | undefined, unit: string): PublishModuleFact | null {
  if (root === null || root === undefined || unit === '') return null;
  const found = modulesIn(root).find((one) => one.unit === unit);
  if (found === undefined) return null;
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(found.dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  if (typeof manifest !== 'object' || manifest === null) return null;
  const record = manifest as Record<string, unknown>;
  return {
    dir: found.dir,
    name: typeof record['name'] === 'string' ? record['name'].trim() : '',
    author: authorOf(record),
  };
}

function siblingAuthorOf(root: string, unit: string): string | undefined {
  const authors = new Set<string>();
  for (const module of modulesIn(root)) {
    if (module.unit === unit) continue;
    try {
      const manifest: unknown = JSON.parse(readFileSync(join(module.dir, 'package.json'), 'utf8'));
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
): Promise<string | undefined> {
  const fact = moduleFactOf(root, unit);
  if (fact === null) return undefined;
  if (fact.author !== '') return fact.author;
  const source = selectedGitSource();
  if (source !== undefined && fact.name !== '') {
    const published = publishedEntryOf(publishedIndexOf(source), fact.name)?.author ?? '';
    if (published !== '') return published;
  }
  const sibling = root === null || root === undefined ? undefined : siblingAuthorOf(root, unit);
  if (sibling !== undefined) return sibling;
  const local = await localGitIdentityOf(fact.dir, runGit);
  if (local !== undefined) return local;
  return lastCommitAuthorOf(fact.dir, runGit);
}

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
  const found = modulesIn(root).find((one) => one.unit === unit);
  if (found === undefined) return null;
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(found.dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  if (typeof manifest !== 'object' || manifest === null) return null;
  const record = manifest as Record<string, unknown>;
  const name = typeof record['name'] === 'string' ? record['name'] : '';
  const version = typeof record['version'] === 'string' ? record['version'] : '';
  if (name === '' || version === '') return null;
  const publishConfig = record['publishConfig'];
  const registry =
    typeof publishConfig === 'object' && publishConfig !== null
      ? (publishConfig as Record<string, unknown>)['registry']
      : undefined;
  const askedTarget = (options.target ?? '').trim();
  const askedSource = (options.source ?? '').trim();
  const snapshot = sourcesSnapshotOf();
  const marketScope = askedTarget === '' || askedTarget === 'market';
  const marketSource =
    marketScope ? gitSourceFrom(snapshot, askedSource) : undefined;
  const market = marketSource === undefined ? undefined : marketOf(found.dir, name, version, marketSource);
  const marketEntry = market === undefined ? undefined : publishedEntryOf(market.index, name);
  const declaredLabels = labelsOfManifest(record);
  const labels =
    declaredLabels.length > 0 || marketEntry === undefined ? declaredLabels : marketEntryLabels(marketEntry);
  const declaredCategory = categoryOfManifest(record);
  const category =
    declaredCategory !== '' || marketEntry === undefined
      ? declaredCategory
      : (marketEntry.metadata?.category ?? '');
  const categories =
    market?.index === undefined
      ? undefined
      : [
          ...new Set(
            market.index.plugins.flatMap((one) => {
              const value = one.metadata?.category;
              return value === undefined || value === '' ? [] : [value];
            }),
          ),
        ].sort((left, right) => left.localeCompare(right, 'zh'));
  const target = targetVersionOf(version, (options.version ?? '').trim(), market?.market);
  const askedAuthor = (options.author ?? '').trim();
  const author = askedAuthor === '' ? authorOf(record) : askedAuthor;
  const claim =
    market === undefined
      ? undefined
      : claimOf(market.index ?? EMPTY_INDEX, {
          name,
          publisher: author,
          unit,
          artifactPath: marketArtifactRoot(name),
        });
  const sources = marketScope ? sourcesOf(snapshot) : undefined;
  const sourceProblem = marketScope ? sourceProblemOf(snapshot, askedSource) : undefined;
  const acceptance = acceptanceOf(found.dir);
  return {
    name,
    version,
    ...(author === '' ? {} : { author }),
    ...(labels.length === 0 ? {} : { labels }),
    ...(category === '' ? {} : { category }),
    ...(categories === undefined ? {} : { categories }),
    ...(typeof registry === 'string' && registry !== '' ? { registry } : {}),
    ...(market === undefined ? {} : { market: market.market }),
    ...(sources === undefined ? {} : { sources }),
    ...(marketScope && !snapshot.readable ? { sourcesProblem: 'unreadable' as const } : {}),
    ...(sourceProblem === undefined ? {} : { sourceProblem }),
    ...(acceptance === undefined ? {} : { acceptance }),
    ...(claim === undefined ? {} : { claim }),
    changelog: changelogOf(found.dir, target, (options.changelog ?? '').trim(), kindOf(options.changelogType)),
  };
}

function categoryOfManifest(record: Record<string, unknown>): string {
  const dsh = record['dsh'];
  const workbench =
    dsh !== null && typeof dsh === 'object' ? (dsh as Record<string, unknown>)['workbench'] : undefined;
  const market =
    workbench !== null && typeof workbench === 'object'
      ? (workbench as Record<string, unknown>)['market']
      : undefined;
  const category =
    market !== null && typeof market === 'object' ? (market as Record<string, unknown>)['category'] : undefined;
  return typeof category === 'string' ? category.trim() : '';
}

function labelsOfManifest(record: Record<string, unknown>): readonly string[] {
  const dsh = record['dsh'];
  const workbench =
    dsh !== null && typeof dsh === 'object' ? (dsh as Record<string, unknown>)['workbench'] : undefined;
  const market =
    workbench !== null && typeof workbench === 'object'
      ? (workbench as Record<string, unknown>)['market']
      : undefined;
  const labels =
    market !== null && typeof market === 'object' ? (market as Record<string, unknown>)['labels'] : undefined;
  if (!Array.isArray(labels)) return [];
  return [
    ...new Set(labels.flatMap((one) => (typeof one === 'string' && one.trim() !== '' ? [one.trim()] : []))),
  ];
}

function targetVersionOf(
  version: string,
  asked: string,
  market: MarketPublishDestination | undefined,
): string {
  if (asked === '') return market?.nextVersion ?? version;
  if (/^(major|minor|patch)$/.test(asked)) return bumped(version, asked) ?? version;
  return asked;
}

function kindOf(given: string | undefined): ChangelogKind {
  const wanted = (given ?? '').trim();
  return (CHANGELOG_KINDS as readonly string[]).includes(wanted) ? (wanted as ChangelogKind) : 'changed';
}

function changelogOf(dir: string, version: string, note: string, kind: ChangelogKind): PublishChangelog {
  let text: string | undefined;
  try {
    text = readFileSync(join(dir, CHANGELOG_FILE), 'utf8');
  } catch {
    text = undefined;
  }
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
