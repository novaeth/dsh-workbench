import type { ProfileModule } from '@dsh-workbench/shared/host-internal/adapters';
import type {
  DiscoverCompat,
  DiscoverDoc,
  DiscoverDocKind,
  DiscoverEntry,
  DiscoverFilter,
  DiscoverInstallState,
  DiscoverPayload,
  DiscoverProblem,
  DiscoverSourceRow,
  DiscoverVersionRow,
  MarketIndex,
  MarketIndexEntry,
  MarketIndexVersion,
  MarketSourceConfig,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { DEFAULT_NPM_REGISTRY, now as clockNow } from '@dsh-workbench/shared/host-internal/runtime';
import { mapWithLimit } from '@dsh-workbench/shared/host-internal/runtime';
import { sourceCapabilitiesOf } from '@dsh-workbench/shared/host-internal/supply';
import {
  checkVersionRange,
  prereleaseChannelOf,
  runningVersionOf,
  visibleLatestVersionOf,
} from '@dsh-workbench/shared/host-internal/runtime';
import {
  compareSemver,
  filterMarketIndex,
  marketEntryLabels,
  marketInstallTarget,
  marketSourceOf,
  sameSourceUrl,
} from '@dsh-workbench/shared/host-internal/supply';
import type { GitRunner } from '@/shared/api/host/git/git-process';
import type { MarketIndexReader } from '@/shared/api/host/market/market-index-fetch';
import type { MarketDocReader } from '@/shared/api/host/market/market-doc';
import { createMarketCacheBlobReader } from '@/shared/api/host/market/market-cache-blob';
import { sourceFilePath, type MarketFetchOptions } from '@/shared/api/host/market/market-source-cache';
import { createNpmPackumentReader, type NpmPackumentReader } from '@/shared/api/host/market/npm-packument';
import type { MarketSourcesStore } from '@/shared/api/host/market/market-sources-store';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { effectiveRegistryOf } from '@/shared/api/host/market/effective-registry';
import { workbenchEntryOf } from '../market-transaction/market-entry';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export interface MarketDiscover {
  snapshot(filter?: DiscoverFilter & { readonly force?: boolean }): Promise<DiscoverPayload>;
  document(name: string, version: string, kind: DiscoverDocKind): Promise<DiscoverDoc>;
}

export interface MarketDiscoverOptions extends MarketFetchOptions {
  readonly store: MarketSourcesStore;
  readonly reader: MarketIndexReader;
  readonly docs: MarketDocReader;
  readonly installedDocs?:
    | ((name: string, version: string, kind: DiscoverDocKind) => DiscoverDoc | Promise<DiscoverDoc>)
    | undefined;
  readonly modules: () => readonly ProfileModule[];
  readonly defaultRegistry: () => Promise<string | undefined>;
  readonly profilePath?: string | undefined;
  readonly root?: string | undefined;
  readonly runGit?: GitRunner | undefined;
  readonly packuments?: NpmPackumentReader | undefined;
  readonly shellVersion?: string | undefined;
  readonly peerTtlMs?: number | undefined;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
}

function explainProblem(problem: DiscoverProblem, profilePath: string | undefined): DiscoverProblem {
  if (problem.kind !== 'sandbox' || profilePath === undefined || profilePath === '') return problem;
  return {
    ...problem,
    detail: `被系统拦截：工作台按 DSH_HOME 声明的可写根未覆盖该命令的缓存目录，命令被沙箱阻止。\n这是工作台自身的问题，不需要修改工作台配置。把这一屏与 DSH_HOME 报告给工作台维护者，或先在工作台外手动添加该来源（${profilePath}）。`,
  };
}

const DEFAULT_PEER_TTL_MS = 10 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 15 * 1000;
const ENTRY_CONCURRENCY = 2;
const VERSION_CONCURRENCY = 4;
const CORE_PEER = PLUGIN_ID;

function stateOf(installed: ProfileModule | undefined, version: string, latest: string): DiscoverInstallState {
  if (installed === undefined) return 'not-installed';
  if (installed.version === version) return 'installed';
  const order = compareSemver(latest, installed.version) ?? 0;
  if (order > 0 && version === latest) return 'update-available';
  return 'different-version';
}

export function installTargetOf(
  entry: DiscoverEntry,
  version: string,
): { readonly spec: string; readonly registry?: string } | undefined {
  const row = entry.versions.find((item) => item.version === version);
  if (row === undefined) return undefined;
  return marketInstallTarget(entry.name, version, row.source);
}

export function createMarketDiscover(options: MarketDiscoverOptions): MarketDiscover {
  const {
    now = clockNow,
    peerTtlMs = DEFAULT_PEER_TTL_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    shellVersion = runningVersionOf(import.meta.url),
    fetchImpl = globalThis.fetch,
  } = options;
  const peerCache = new Map<string, { readonly at: number; readonly peer?: string }>();
  const packuments =
    options.packuments ??
    createNpmPackumentReader({
      fetchImpl,
      now,
      timeoutMs,
      ttlMs: peerTtlMs,
      ...(options.logger === undefined ? {} : { logger: options.logger }),
    });
  const blobs =
    options.root === undefined || options.runGit === undefined
      ? undefined
      : createMarketCacheBlobReader({
          root: options.root,
          runGit: options.runGit,
          timeoutMs,
          ...(options.logger === undefined ? {} : { logger: options.logger }),
        });

  function compatOf(peer: string | undefined): DiscoverCompat {
    if (peer === undefined || peer.trim() === '') return 'ok';
    if (shellVersion === undefined) return 'unknown';
    const verdict = checkVersionRange(peer, shellVersion);
    return verdict === 'satisfied' ? 'ok' : verdict === 'unsatisfied' ? 'incompatible' : 'unknown';
  }

  async function npmPeer(registry: string, name: string, version: string): Promise<string | undefined> {
    const outcome = await packuments.read(registry, name);
    if (!outcome.ok) {
      hostLogOf(options).warn(`读 ${name}@${version} 的 peer 失败：${outcome.problem.detail ?? outcome.problem.kind}`,
      );
      return undefined;
    }
    return outcome.document.versions?.[version]?.peerDependencies?.[CORE_PEER];
  }

  async function gitPeer(source: MarketSourceConfig, version: MarketIndexVersion): Promise<string | undefined> {
    const git = version.source;
    if (git.type !== 'git') return undefined;
    if (!sameSourceUrl(source.url, git.url)) return undefined;
    if (blobs === undefined) return undefined;
    const key = `${git.commit}|${git.path ?? ''}`;
    const cached = peerCache.get(key);
    if (cached !== undefined && now() - cached.at < peerTtlMs) return cached.peer;
    const file = sourceFilePath(git.path, 'package.json');
    const blob = await blobs.read(source, git.commit, file);
    if (blob.state === 'unavailable') {
      hostLogOf(options).warn(`读 git 条目的 package.json 失败：${blob.problem.detail ?? blob.problem.kind}`,
      );
    }
    if (blob.state !== 'text') return undefined;
    try {
      const manifest = JSON.parse(blob.text) as {
        readonly peerDependencies?: Readonly<Record<string, string>>;
      };
      const peer = manifest.peerDependencies?.[CORE_PEER];
      peerCache.set(key, { at: now(), peer });
      return peer;
    } catch (error) {
      hostLogOf(options).warn(`读 git 条目的 package.json 失败：${String(error)}`);
      return undefined;
    }
  }

  async function peerOf(
    source: MarketSourceConfig,
    name: string,
    version: MarketIndexVersion,
    installed: ProfileModule | undefined,
  ): Promise<string | undefined> {
    if (version.source.type === 'git') return gitPeer(source, version);
    const registry =
      (await effectiveRegistryOf({
        explicit: version.source.registry,
        pkg: name,
        profileDir: options.profilePath,
        installed,
        managerDefault: options.defaultRegistry,
      })) ?? DEFAULT_NPM_REGISTRY;
    return npmPeer(registry, name, version.version);
  }

  async function rowsOf(
    entry: MarketIndexEntry,
    source: MarketSourceConfig,
    installed: ProfileModule | undefined,
    latest: string,
  ): Promise<readonly DiscoverVersionRow[]> {
    return mapWithLimit(entry.versions, VERSION_CONCURRENCY, async (version) => {
      const peer = await peerOf(source, entry.name, version, installed);
      return {
        version: version.version,
        prerelease: prereleaseChannelOf(version.version) !== undefined,
        ...(version.publishTimestamp === undefined ? {} : { publishTimestamp: version.publishTimestamp }),
        source: version.source,
        ...(version.engines === undefined ? {} : { engines: version.engines }),
        compat: compatOf(peer),
        ...(peer === undefined || peer === '' ? {} : { peer }),
        install: stateOf(installed, version.version, latest),
      };
    });
  }

  async function payloadOf(
    source: MarketSourceConfig,
    index: MarketIndex,
    sources: readonly DiscoverSourceRow[],
    selected: string,
    filter: DiscoverFilter,
    fetchedAt?: number,
    commit?: string,
  ): Promise<DiscoverPayload> {
    const eligible = index.plugins.filter(workbenchEntryOf);
    const filtered = filterMarketIndex({ ...index, plugins: eligible }, filter);
    const byPkg = new Map(options.modules().map((item) => [item.pkg, item] as const));
    const channels = options.readPrereleaseChannels();
    const entries = await mapWithLimit(filtered, ENTRY_CONCURRENCY, async (entry) => {
      const installed = byPkg.get(entry.name);
      const latestVersion = visibleLatestVersionOf(
        entry.versions.map((one) => one.version),
        channels,
      );
      return {
        name: entry.name,
        ...(entry.title === undefined ? {} : { title: entry.title }),
        ...(entry.description === undefined ? {} : { description: entry.description }),
        ...(entry.author === undefined ? {} : { author: entry.author }),
        ...(entry.homepage === undefined ? {} : { homepage: entry.homepage }),
        ...(entry.icon === undefined ? {} : { icon: entry.icon }),
        ...(entry.metadata?.category === undefined ? {} : { category: entry.metadata.category }),
        labels: marketEntryLabels(entry),
        ...(entry.metadata?.keywords === undefined ? {} : { keywords: entry.metadata.keywords }),
        ...(installed === undefined ? {} : { installedVersion: installed.version }),
        ...(latestVersion === undefined ? {} : { latestVersion }),
        versions: await rowsOf(entry, source, installed, latestVersion ?? ''),
      };
    });
    return {
      state: 'ready',
      sources,
      selected,
      entries,
      ...(fetchedAt === undefined ? {} : { fetchedAt }),
      ...(commit === undefined ? {} : { commit }),
    };
  }

  async function snapshot(filter: DiscoverFilter & { readonly force?: boolean } = {}): Promise<DiscoverPayload> {
    const payload = options.store.read();
    const { sources } = payload;
    const rows: DiscoverSourceRow[] = sources.map((source) => ({
      ...source,
      writable: sourceCapabilitiesOf(source).writable,
    }));
    const source = marketSourceOf(payload);
    if (source === undefined) {
      return { state: 'no-source', sources: rows, selected: null, entries: [] };
    }
    const read = await options.reader.read(source, filter.force === true ? { force: true } : {});
    if (!read.ok) {
      if (read.cached === undefined) {
        return {
          state: read.problem.kind === 'format' ? 'invalid' : 'unreadable',
          sources: rows,
          selected: source.id,
          entries: [],
          problem: explainProblem(read.problem, options.profilePath),
        };
      }
      return {
        ...(await payloadOf(source, read.cached.index, rows, source.id, filter, read.cached.fetchedAt, read.cached.commit)),
        stale: true,
        problem: explainProblem(read.problem, options.profilePath),
      };
    }
    return payloadOf(source, read.index, rows, source.id, filter, read.fetchedAt, read.commit);
  }

  async function installedDoc(name: string, version: string, kind: DiscoverDocKind): Promise<DiscoverDoc | undefined> {
    if (options.installedDocs === undefined) return undefined;
    const doc = await options.installedDocs(name, version, kind);
    return doc.ok ? doc : undefined;
  }

  async function document(
    name: string,
    version: string,
    kind: DiscoverDocKind,
  ): Promise<DiscoverDoc> {
    const payload = options.store.read();
    const source = marketSourceOf(payload);
    if (source === undefined) {
      return (
        (await installedDoc(name, version, kind)) ?? {
          ok: false,
          kind,
          version,
          reason: 'unavailable',
          detail: '没有选中的模块来源',
        }
      );
    }
    const read = await options.reader.read(source);
    const index = read.ok ? read.index : read.cached?.index;
    if (index === undefined) {
      return (
        (await installedDoc(name, version, kind)) ?? {
          ok: false,
          kind,
          version,
          reason: 'unavailable',
          ...(read.ok ? {} : { detail: read.problem.detail }),
        }
      );
    }
    const row = index.plugins
      .find((one) => one.name === name)
      ?.versions.find((one) => one.version === version);
    if (row === undefined) {
      return (
        (await installedDoc(name, version, kind)) ?? { ok: false, kind, version, reason: 'missing' }
      );
    }
    const doc = await options.docs.read(source, { name, version, source: row.source }, kind);
    if (doc.ok) return doc;
    return (await installedDoc(name, version, kind)) ?? doc;
  }

  return { snapshot, document };
}
