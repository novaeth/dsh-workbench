import type { DiscoverProblem, MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { GitRunner, GitRunResult } from '../git/git-process.js';
import {
  classifyGitFailure,
  marketSourcePathsOf,
  missingGitText,
} from './market-source-cache';
import { gitFetchWithLockRetry, thrownGitProblemOf } from './remote-read';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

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
    return gitFetchWithLockRetry<GitRunResult>({
      fetch: () => options.runGit(args, { cwd: repo, timeoutMs: options.timeoutMs }),
      repo,
      now: at,
      ...(options.logger === undefined ? {} : { logger: options.logger }),
    });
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
        const problem = thrownGitProblemOf(error);
        hostLogOf(options).warn(`读 ${file} 失败：${problem.detail}`);
        return { state: 'unavailable', problem };
      }
    },
  };
}