import type { DiscoverProblem, MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import type { GitRunner, GitRunResult } from '../git/git-process.js';
import {
  classifyGitFailure,
  clearStaleMarketLock,
  marketSourcePathsOf,
  missingGitText,
} from './market-source-cache';

export type MarketCacheBlob =
  | { readonly state: 'text'; readonly text: string }
  | { readonly state: 'missing'; readonly detail: string }
  | { readonly state: 'unavailable'; readonly problem: DiscoverProblem };

export interface MarketCacheBlobReader {
  read(source: MarketSourceConfig, commit: string, file: string): Promise<MarketCacheBlob>;
}

export interface MarketCacheBlobOptions {
  readonly root: string;
  readonly runGit: GitRunner;
  readonly timeoutMs: number;
  readonly maxBytes?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly logger?: { warn?(message: string): void } | undefined;
}

export function createMarketCacheBlobReader(options: MarketCacheBlobOptions): MarketCacheBlobReader {
  const at = options.now ?? Date.now;

  function show(repo: string, commit: string, file: string): Promise<GitRunResult> {
    return options.runGit(['show', `${commit}:${file}`], {
      cwd: repo,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
    });
  }

  async function hasCommit(repo: string, commit: string): Promise<boolean> {
    const checked = await options.runGit(['cat-file', '-e', `${commit}^{commit}`], {
      cwd: repo,
      timeoutMs: options.timeoutMs,
    });
    return checked.exitCode === 0;
  }

  async function fetchCommit(repo: string, commit: string): Promise<GitRunResult> {
    const args = ['fetch', '--depth', '1', 'origin', commit];
    const first = await options.runGit(args, { cwd: repo, timeoutMs: options.timeoutMs });
    if (first.exitCode === 0) return first;
    if (!clearStaleMarketLock(repo, first.stderr, at(), options.logger)) return first;
    return options.runGit(args, { cwd: repo, timeoutMs: options.timeoutMs });
  }

  return {
    read: async (source, commit, file) => {
      const repo = marketSourcePathsOf(options.root, source).repo;
      try {
        let result = await show(repo, commit, file);
        if (result.exitCode !== 0 && !(await hasCommit(repo, commit))) {
          const fetched = await fetchCommit(repo, commit);
          if (fetched.exitCode === 0) result = await show(repo, commit, file);
        }
        if (result.exitCode !== 0) {
          const stderr = result.stderr.trim();
          return missingGitText(stderr)
            ? { state: 'missing', detail: stderr }
            : { state: 'unavailable', problem: classifyGitFailure(result.stderr, result.timedOut) };
        }
        return { state: 'text', text: result.stdout };
      } catch (error) {
        const detail = messageOf(error);
        options.logger?.warn?.(`[dsh-workbench] 读 ${file} 失败：${detail}`);
        return {
          state: 'unavailable',
          problem: /not found|no such file|ENOENT/i.test(detail)
            ? { kind: 'git-missing', detail }
            : { kind: 'git-network', detail },
        };
      }
    },
  };
}