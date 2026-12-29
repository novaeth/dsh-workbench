import { existsSync, mkdirSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type {
  DiscoverProblem,
  IndexSourceSpec,
  MarketSourceConfig,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  marketIndexDirOf,
  marketSourceKey,
  quoteShellArg,
} from '@dsh-workbench/shared/host-internal';
import { withoutAskpassNoise } from '../git/git-exec.js';

export const MARKET_SANDBOX_DETAIL = '被系统拦住了：这个 profile 的可写根盖不住工作台的缓存目录';
export const MARKET_CACHE_FILE_NAMES = ['repo.git', 'index.json', 'meta.json'] as const;

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface MarketSourcePaths {
  readonly base: string;
  readonly directory: string;
  readonly indexFile: string;
  readonly metaFile: string;
  readonly repo: string;
  readonly worktree: string;
}

export type MarketCacheLogger = { warn?(message: string): void } | undefined;

export function marketIndexBaseOf(root: string): string {
  return join(root, 'market-index');
}

export function marketSourcesFileOf(root: string): string {
  return join(marketIndexBaseOf(root), 'sources.json');
}

export function marketIndexDirIn(source: { readonly path?: string | undefined }): string {
  return marketIndexDirOf(source.path);
}

export function marketSourcePathsOf(root: string, source: IndexSourceSpec): MarketSourcePaths {
  const base = marketIndexBaseOf(root);
  const directory = join(base, marketSourceKey(source));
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

export function gitShowCommandOf(repo: string, commit: string, file: string): string {
  return `git -C ${quoteShellArg(repo)} show ${commit}:${quoteShellArg(file)}`;
}

export function tailOfStderr(text: string): string {
  const lines = withoutAskpassNoise(text)
    .split('\n')
    .filter((line) => line !== '');
  return lines.slice(-3).join(' ');
}

export function sandboxBlockedText(text: string): boolean {
  const lower = text.toLowerCase();
  return lower.includes('operation not permitted') || /\beperm\b/.test(lower);
}

export function missingGitText(text: string): boolean {
  return /does not exist|exists on disk, but not in|path .* not in|unknown revision|not found/i.test(text);
}

export function classifyGitFailure(stderr: string, timedOut: boolean): DiscoverProblem {
  if (timedOut) return { kind: 'timeout', detail: 'git 拉取超时' };
  const text = stderr.toLowerCase();
  if (sandboxBlockedText(text)) return { kind: 'sandbox', detail: MARKET_SANDBOX_DETAIL };
  if (/couldn'?t find remote ref\s+["']?head/.test(text) || /could not find remote ref\s+["']?head/.test(text)) {
    return { kind: 'git-empty', detail: '仓库还没有任何提交' };
  }
  if (/couldn'?t find remote ref|could not find remote ref|not found in upstream origin/.test(text)) {
    return { kind: 'git-file', detail: '这个分支在仓库里不存在' };
  }
  if (text.includes('permission denied') || text.includes('authentication failed') || text.includes('could not read username')) {
    return { kind: 'git-auth', detail: tailOfStderr(stderr) };
  }
  if (text.includes('does not exist') || text.includes('exists on disk, but not in')) {
    return { kind: 'git-file', detail: tailOfStderr(stderr) };
  }
  return { kind: 'git-network', detail: tailOfStderr(stderr) };
}

const STALE_LOCK_MS = 5_000;
const LOCK_CREATE = /unable to create '([^']+\.lock)': file exists/i;

export function clearStaleMarketLock(repo: string, stderr: string, at: number, logger: MarketCacheLogger): boolean {
  const named = LOCK_CREATE.exec(stderr)?.[1];
  if (named === undefined) return false;
  const file = resolve(named);
  try {
    const root = realpathSync(repo);
    const directory = realpathSync(dirname(file));
    if (directory !== root && !directory.startsWith(`${root}${sep}`)) return false;
    const info = statSync(file);
    if (!info.isFile() || at - info.mtimeMs < STALE_LOCK_MS) return false;
    rmSync(file, { force: true });
    return true;
  } catch (error) {
    logger?.warn?.(`[dsh-workbench] 清理缓存仓库里的 ${file} 失败：${String(error)}`);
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
