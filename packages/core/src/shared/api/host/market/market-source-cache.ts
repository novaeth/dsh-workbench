import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type {
  DiscoverProblem,
  IndexSourceSpec,
  MarketSourceConfig,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { gitFailureKindOf } from '@dsh-workbench/shared/host-internal/git';
import { marketIndexBase, marketSourceDir } from '@dsh-workbench/shared/host-internal/data';
import { hostInside } from '@dsh-workbench/shared/host-internal/runtime';
import { marketIndexDirOf, marketSourceKey } from '@dsh-workbench/shared/host-internal/supply';
import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';
import { withoutAskpassNoise } from '../git/git-exec.js';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export const MARKET_SANDBOX_DETAIL = '被系统拦住了：这个 profile 的可写根盖不住工作台的缓存目录';
export const MARKET_CACHE_FILE_NAMES = ['repo.git', 'index.json', 'meta.json'] as const;

export interface MarketSourcePaths {
  readonly base: string;
  readonly directory: string;
  readonly indexFile: string;
  readonly metaFile: string;
  readonly repo: string;
  readonly worktree: string;
}

export type MarketCacheLogger = { warn?(message: string): void } | undefined;

export interface MarketFetchOptions {
  readonly fetchImpl?: ((url: string, init: RequestInit) => Promise<Response>) | undefined;
  readonly now?: (() => number) | undefined;
  readonly timeoutMs?: number | undefined;
  readonly logger?: { warn?(message: string): void } | undefined;
}

export function marketIndexBaseOf(root: string): string {
  return marketIndexBase(root);
}

export function marketSourcesFileOf(root: string): string {
  return join(marketIndexBaseOf(root), 'sources.json');
}

export function marketIndexDirIn(source: { readonly path?: string | undefined }): string {
  return marketIndexDirOf(source.path);
}

export function marketSourcePathsOf(root: string, source: IndexSourceSpec): MarketSourcePaths {
  const base = marketIndexBaseOf(root);
  const directory = marketSourceDir(marketSourceKey(source), root);
  return {
    base,
    directory,
    indexFile: join(directory, 'index.json'),
    metaFile: join(directory, 'meta.json'),
    repo: join(directory, 'repo.git'),
    worktree: join(directory, 'worktree'),
  };
}

export function sourceFilePath(gitPath: string | undefined, name: string): string {
  const directory = (gitPath ?? '').replace(/^\/+|\/+$/g, '');
  return directory === '' ? name : `${directory}/${name}`;
}

export function tailOfStderr(text: string): string {
  return outputTailOf(withoutAskpassNoise(text), { lines: 3, joiner: ' ', dropEmpty: true });
}

export function sandboxBlockedText(text: string): boolean {
  return gitFailureKindOf(text) === 'sandbox';
}

export function missingGitText(text: string): boolean {
  return /does not exist|exists on disk, but not in|path .* not in|unknown revision|not found/i.test(text);
}

export function classifyGitFailure(stderr: string, timedOut: boolean): DiscoverProblem {
  const kind = gitFailureKindOf(stderr, timedOut);
  if (kind === 'timeout') return { kind: 'timeout', detail: 'git 拉取超时' };
  if (kind === 'sandbox') return { kind: 'sandbox', detail: MARKET_SANDBOX_DETAIL };
  if (kind === 'missing-head') return { kind: 'git-empty', detail: '仓库还没有任何提交' };
  if (kind === 'missing-ref') return { kind: 'git-file', detail: '这个分支在仓库里不存在' };
  if (kind === 'auth') return { kind: 'git-auth', detail: tailOfStderr(stderr) };
  if (kind === 'not-found') return { kind: 'git-file', detail: tailOfStderr(stderr) };
  if (kind === 'denied') return { kind: 'git-network', detail: tailOfStderr(stderr) };
  return { kind: 'git-network', detail: tailOfStderr(stderr) };
}

const STALE_LOCK_MS = 5_000;
const LOCK_CREATE = /unable to create '([^']+\.lock)': file exists/i;

export function clearStaleMarketLock(repo: string, stderr: string, at: number, logger: MarketCacheLogger): boolean {
  const named = LOCK_CREATE.exec(stderr)?.[1];
  if (named === undefined) return false;
  const file = resolve(named);
  try {
    if (!hostInside(repo, dirname(file), { real: 'require' })) return false;
    const info = statSync(file);
    if (!info.isFile() || at - info.mtimeMs < STALE_LOCK_MS) return false;
    rmSync(file, { force: true });
    return true;
  } catch (error) {
    hostLogOf(logger).warn(`清理缓存仓库里的 ${file} 失败：${String(error)}`);
    return false;
  }
}

export function forgetMarketSourceCache(
  root: string,
  previous: MarketSourceConfig,
  next: MarketSourceConfig,
): void {
  const oldPaths = marketSourcePathsOf(root, previous);
  const nextPaths = marketSourcePathsOf(root, next);
  if (marketSourceKey(previous) !== marketSourceKey(next)) {
    if (existsSync(oldPaths.worktree) && !existsSync(nextPaths.worktree)) {
      mkdirSync(nextPaths.directory, { recursive: true });
      renameSync(oldPaths.worktree, nextPaths.worktree);
    }
    rmSync(oldPaths.directory, { recursive: true, force: true });
  }
  for (const name of MARKET_CACHE_FILE_NAMES) {
    rmSync(join(nextPaths.directory, name), { recursive: true, force: true });
  }
}
