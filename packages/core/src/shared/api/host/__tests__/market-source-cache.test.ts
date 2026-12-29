import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import { marketSourceKey } from '@dsh-workbench/shared/host-internal';
import {
  MARKET_SANDBOX_DETAIL,
  classifyGitFailure,
  clearStaleMarketLock,
  forgetMarketSourceCache,
  gitShowCommandOf,
  marketIndexBaseOf,
  marketIndexDirIn,
  marketSourcePathsOf,
  marketSourcesFileOf,
  missingGitText,
  sandboxBlockedText,
  sourceFilePath,
  tailOfStderr,
} from '../market/market-source-cache';

const SOURCE: MarketSourceConfig = {
  id: 'company',
  label: '公司市场',
  kind: 'git',
  url: 'https://git.company.com/wb/market.git',
  ref: 'main',
};

const roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-market-cache-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

describe('marketSourcePathsOf', () => {
  it('缓存目录与文件路径都由 root 与来源 key 推出', () => {
    const root = '/tmp/wb-root';
    const paths = marketSourcePathsOf(root, SOURCE);
    const directory = join(root, 'market-index', marketSourceKey(SOURCE));

    expect(marketIndexBaseOf(root)).toBe(join(root, 'market-index'));
    expect(marketSourcesFileOf(root)).toBe(join(root, 'market-index', 'sources.json'));
    expect(paths.base).toBe(join(root, 'market-index'));
    expect(paths.directory).toBe(directory);
    expect(paths.indexFile).toBe(join(directory, 'index.json'));
    expect(paths.metaFile).toBe(join(directory, 'meta.json'));
    expect(paths.repo).toBe(join(directory, 'repo.git'));
    expect(paths.worktree).toBe(join(directory, 'worktree'));
  });

  it('仓库内文件路径按 git 目录归一', () => {
    expect(sourceFilePath(undefined, 'index.json')).toBe('index.json');
    expect(sourceFilePath('', 'index.json')).toBe('index.json');
    expect(sourceFilePath('/market/', 'index.json')).toBe('market/index.json');
    expect(sourceFilePath('///', 'meta.json')).toBe('meta.json');
  });

  it('仓内索引目录按来源 path 归一，缺省是 market', () => {
    expect(marketIndexDirIn({})).toBe('market');
    expect(marketIndexDirIn({ path: '' })).toBe('market');
    expect(marketIndexDirIn({ path: '///' })).toBe('market');
    expect(marketIndexDirIn({ path: '/index/' })).toBe('index');
    expect(marketIndexDirIn({ path: 'docs/market/' })).toBe('docs/market');
  });
});

describe('git 命令、stderr 与失败分类', () => {
  it('git show 指向缓存仓库的指定文件', () => {
    const command = gitShowCommandOf('/tmp/wb/cache.git', 'HEAD', 'market.json');

    expect(command).toContain('git -C');
    expect(command).toContain('/tmp/wb/cache.git');
    expect(command).toContain('show HEAD:');
    expect(command).toContain('market.json');
  });

  it('stderr 尾巴保留最后三行非空内容', () => {
    expect(tailOfStderr('one\ntwo\n\nthree\nfour\n')).toBe('two three four');
  });

  it('失败分类保持各码与详情文案', () => {
    expect(classifyGitFailure('', true)).toEqual({ kind: 'timeout', detail: 'git 拉取超时' });
    expect(classifyGitFailure('fatal: Operation not permitted', false)).toEqual({
      kind: 'sandbox',
      detail: MARKET_SANDBOX_DETAIL,
    });
    expect(classifyGitFailure("fatal: couldn't find remote ref HEAD", false)).toEqual({
      kind: 'git-empty',
      detail: '仓库还没有任何提交',
    });
    expect(classifyGitFailure("fatal: couldn't find remote ref refs/heads/nope", false)).toEqual({
      kind: 'git-file',
      detail: '这个分支在仓库里不存在',
    });
    expect(classifyGitFailure('fatal: Authentication failed for repo', false)).toEqual({
      kind: 'git-auth',
      detail: 'fatal: Authentication failed for repo',
    });
    expect(classifyGitFailure("fatal: path 'market.json' does not exist in 'HEAD'", false)).toEqual({
      kind: 'git-file',
      detail: "fatal: path 'market.json' does not exist in 'HEAD'",
    });
    expect(classifyGitFailure('fatal: unable to access remote', false)).toEqual({
      kind: 'git-network',
      detail: 'fatal: unable to access remote',
    });
    expect(sandboxBlockedText('get EPERM')).toBe(true);
    expect(missingGitText('fatal: path x does not exist')).toBe(true);
  });
});

describe('缓存锁与来源切换清理', () => {
  it('只清理仓库内超过陈旧窗口的锁文件', () => {
    const root = tempRoot();
    const repo = join(root, 'repo.git');
    mkdirSync(repo);
    const lock = join(repo, 'index.lock');
    const warnings: string[] = [];
    const logger = { warn: (message: string) => warnings.push(message) };

    writeFileSync(lock, '');
    const now = Date.now();
    expect(clearStaleMarketLock(repo, `fatal: unable to create '${lock}': file exists`, now, logger)).toBe(false);

    utimesSync(lock, new Date(now - 10_000), new Date(now - 10_000));
    expect(clearStaleMarketLock(repo, `fatal: unable to create '${lock}': file exists`, now, logger)).toBe(true);
    expect(existsSync(lock)).toBe(false);

    const outside = join(root, 'outside.lock');
    writeFileSync(outside, '');
    utimesSync(outside, new Date(now - 10_000), new Date(now - 10_000));
    expect(clearStaleMarketLock(repo, `fatal: unable to create '${outside}': file exists`, now, logger)).toBe(false);
    expect(existsSync(outside)).toBe(true);
    expect(warnings).toEqual([]);
  });

  it('切换来源时迁移 worktree 并清掉新来源的缓存制品', () => {
    const root = tempRoot();
    const next: MarketSourceConfig = { ...SOURCE, ref: 'next' };
    const oldPaths = marketSourcePathsOf(root, SOURCE);
    const nextPaths = marketSourcePathsOf(root, next);

    mkdirSync(oldPaths.worktree, { recursive: true });
    writeFileSync(join(oldPaths.worktree, 'keep.txt'), 'ok');
    forgetMarketSourceCache(root, SOURCE, next);

    expect(existsSync(oldPaths.directory)).toBe(false);
    expect(existsSync(join(nextPaths.worktree, 'keep.txt'))).toBe(true);

    mkdirSync(nextPaths.repo, { recursive: true });
    writeFileSync(nextPaths.indexFile, '{}');
    writeFileSync(nextPaths.metaFile, '{}');
    forgetMarketSourceCache(root, next, next);

    expect(existsSync(nextPaths.repo)).toBe(false);
    expect(existsSync(nextPaths.indexFile)).toBe(false);
    expect(existsSync(nextPaths.metaFile)).toBe(false);
    expect(existsSync(join(nextPaths.worktree, 'keep.txt'))).toBe(true);
  });
});
