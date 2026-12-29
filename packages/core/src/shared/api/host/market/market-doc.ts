import type {
  DiscoverDoc,
  DiscoverDocKind,
  MarketIndexSource,
  MarketSourceConfig,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { DEFAULT_NPM_REGISTRY } from '@dsh-workbench/shared/host-internal';
import { DISCOVER_DOC_FILES, createDiscoverDocReader, missingDocOf } from './discover-doc';
import { messageOf } from '@dsh-workbench/shared/host-internal';
import { marketSourcePathsOf, missingGitText, sourceFilePath } from './market-source-cache';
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
  readonly logger?: { warn?(message: string): void } | undefined;
}

const DEFAULT_TIMEOUT_MS = 15 * 1000;

export function createMarketDocReader(options: MarketDocReaderOptions): MarketDocReader {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const runGit = options.runGit ?? runGitProcess;
  const docs = createDiscoverDocReader(maxBytes === undefined ? {} : { maxBytes });

  function readGit(
    source: MarketSourceConfig,
    target: MarketDocTarget,
    kind: DiscoverDocKind,
  ): Promise<DiscoverDoc> {
    const git = target.source;
    if (git.type !== 'git') return Promise.resolve(missingDocOf(kind, target.version));
    const file = sourceFilePath(git.path, DISCOVER_DOC_FILES[kind]);
    const repo = marketSourcePathsOf(options.root, source).repo;
    return docs.read(kind, target.version, {
      key: `${git.commit}|${git.path ?? ''}`,
      read: async () => {
        const show = () => runGit(['show', `${git.commit}:${file}`], { cwd: repo, timeoutMs, maxBytes });
        const hasCommit = async (): Promise<boolean> => {
          const checked = await runGit(['cat-file', '-e', `${git.commit}^{commit}`], { cwd: repo, timeoutMs });
          return checked.exitCode === 0;
        };
        try {
          let result = await show();
          if (result.exitCode !== 0 && !(await hasCommit())) {
            const fetched = await runGit(['fetch', '--depth', '1', 'origin', git.commit], { cwd: repo, timeoutMs });
            if (fetched.exitCode === 0) result = await show();
          }
          if (result.exitCode !== 0) {
            const text = result.stderr.trim();
            return missingGitText(text)
              ? { state: 'missing' as const }
              : { state: 'unavailable' as const, detail: text };
          }
          return { state: 'text' as const, text: result.stdout };
        } catch (error) {
          options.logger?.warn?.(`[dsh-workbench] 读 ${file} 失败：${messageOf(error)}`);
          return { state: 'unavailable' as const, detail: messageOf(error) };
        }
      },
    });
  }

  function readNpm(target: MarketDocTarget, kind: DiscoverDocKind): Promise<DiscoverDoc> {
    if (kind === 'changelog') return Promise.resolve(missingDocOf(kind, target.version));
    const source = target.source;
    const registry = (source.type === 'npm' ? (source.registry ?? DEFAULT_NPM_REGISTRY) : DEFAULT_NPM_REGISTRY).replace(
      /\/+$/,
      '',
    );
    return docs.read(kind, target.version, {
      key: `${registry}|${target.name}|${target.version}`,
      read: async () => {
        try {
          const response = await fetchImpl(`${registry}/${target.name.replace('/', '%2f')}`, {
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (!response.ok) {
            return { state: 'unavailable' as const, detail: `HTTP ${String(response.status)}` };
          }
          const document = (await response.json()) as {
            readonly readme?: unknown;
            readonly versions?: Readonly<Record<string, { readonly readme?: unknown }>>;
          };
          const text = document.versions?.[target.version]?.readme ?? document.readme;
          if (typeof text !== 'string' || text.trim() === '') return { state: 'missing' as const };
          return { state: 'text' as const, text };
        } catch (error) {
          options.logger?.warn?.(`[dsh-workbench] 读 ${target.name} 的说明失败：${messageOf(error)}`);
          return { state: 'unavailable' as const, detail: messageOf(error) };
        }
      },
    });
  }

  return {
    read: (source, target, kind) =>
      target.source.type === 'git' ? readGit(source, target, kind) : readNpm(target, kind),
  };
}
