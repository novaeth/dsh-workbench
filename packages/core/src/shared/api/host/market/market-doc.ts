import type {
  DiscoverDoc,
  DiscoverDocKind,
  MarketIndexSource,
  MarketSourceConfig,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { DEFAULT_NPM_REGISTRY } from '@dsh-workbench/shared/host-internal/runtime';
import { DISCOVER_DOC_FILES, createDiscoverDocReader, missingDocOf } from './discover-doc';
import { sourceFilePath } from './market-source-cache';
import { createMarketCacheBlobReader } from './market-cache-blob';
import { createNpmPackumentReader, type NpmPackumentReader } from './npm-packument';
import { DEFAULT_REMOTE_TIMEOUT_MS } from './remote-read';
import type { GitRunner } from '../git/git-process.js';
import { runGitProcess } from '../git/git-process.js';

export interface MarketDocTarget {
  readonly name: string;
  readonly version: string;
  readonly source: MarketIndexSource;
}

export interface MarketDocReader {
  read(source: MarketSourceConfig, target: MarketDocTarget, kind: DiscoverDocKind): Promise<DiscoverDoc>;
}

export interface MarketDocReaderOptions {
  readonly root: string;
  readonly runGit?: GitRunner | undefined;
  readonly fetchImpl?: ((url: string, init: RequestInit) => Promise<Response>) | undefined;
  readonly timeoutMs?: number | undefined;
  readonly maxBytes?: number | undefined;
  readonly packuments?: NpmPackumentReader | undefined;
  readonly registryOf?: ((explicit: string | undefined, pkg: string) => Promise<string | undefined>) | undefined;
  readonly logger?: { warn?(message: string): void } | undefined;
}

const DEFAULT_TIMEOUT_MS = DEFAULT_REMOTE_TIMEOUT_MS;

export function createMarketDocReader(options: MarketDocReaderOptions): MarketDocReader {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const runGit = options.runGit ?? runGitProcess;
  const docs = createDiscoverDocReader(maxBytes === undefined ? {} : { maxBytes });
  const packuments =
    options.packuments ??
    createNpmPackumentReader({
      fetchImpl,
      timeoutMs,
      ...(options.logger === undefined ? {} : { logger: options.logger }),
    });
  const registryOf = options.registryOf ?? (async (explicit: string | undefined) => explicit ?? DEFAULT_NPM_REGISTRY);

  const blobs = createMarketCacheBlobReader({
    root: options.root,
    runGit,
    timeoutMs,
    maxBytes,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });

  function readGit(
    source: MarketSourceConfig,
    target: MarketDocTarget,
    kind: DiscoverDocKind,
  ): Promise<DiscoverDoc> {
    const git = target.source;
    if (git.type !== 'git') return Promise.resolve(missingDocOf(kind, target.version));
    const file = sourceFilePath(git.path, DISCOVER_DOC_FILES[kind]);
    return docs.read(kind, target.version, {
      key: `${git.commit}|${git.path ?? ''}`,
      read: async () => {
        const blob = await blobs.read(source, git.commit, file);
        if (blob.state === 'text') return { state: 'text' as const, text: blob.text };
        if (blob.state === 'missing') return { state: 'missing' as const };
        return { state: 'unavailable' as const, detail: blob.problem.detail ?? blob.problem.kind };
      },
    });
  }

  async function readNpm(target: MarketDocTarget, kind: DiscoverDocKind): Promise<DiscoverDoc> {
    if (kind === 'changelog') return missingDocOf(kind, target.version);
    const source = target.source;
    const registry = (
      (await registryOf(source.type === 'npm' ? source.registry : undefined, target.name)) ?? DEFAULT_NPM_REGISTRY
    ).replace(/\/+$/, '');
    return docs.read(kind, target.version, {
      key: `${registry}|${target.name}|${target.version}`,
      read: async () => {
        const outcome = await packuments.read(registry, target.name);
        if (!outcome.ok) {
          return { state: 'unavailable' as const, detail: outcome.problem.detail ?? outcome.problem.kind };
        }
        const text = outcome.document.versions?.[target.version]?.readme ?? outcome.document.readme;
        if (typeof text !== 'string' || text.trim() === '') return { state: 'missing' as const };
        return { state: 'text' as const, text };
      },
    });
  }

  return {
    read: (source, target, kind) =>
      target.source.type === 'git' ? readGit(source, target, kind) : readNpm(target, kind),
  };
}
