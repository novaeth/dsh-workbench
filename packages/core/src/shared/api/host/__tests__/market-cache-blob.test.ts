import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MarketSourceConfig } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { GitRunner } from '../git/git-process';
import { createMarketCacheBlobReader } from '../market/market-cache-blob';
import { marketSourcePathsOf } from '../market/market-source-cache';

const COMMIT = 'a'.repeat(40);
const FILE = 'packages/probe/README.md';

function gitSource(): MarketSourceConfig {
  return { id: 'team', label: '团队', kind: 'git', url: 'https://git.company.com/wb/market.git' };
}

function fakeGit(reply: (args: readonly string[]) => { exitCode: number; stdout?: string; stderr?: string; timedOut?: boolean }) {
  const calls: string[][] = [];
  const runGit: GitRunner = async (args) => {
    calls.push([...args]);
    const outcome = reply(args);
    return {
      exitCode: outcome.exitCode,
      stdout: outcome.stdout ?? '',
      stderr: outcome.stderr ?? '',
      timedOut: outcome.timedOut ?? false,
    };
  };
  return { runGit, calls };
}

describe('createMarketCacheBlobReader：按 commit 从缓存仓库读文件', () => {
  it('show 成功直接返回文本', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-cache-blob-'));
    const fake = fakeGit(() => ({ exitCode: 0, stdout: '# 说明\n' }));
    try {
      const blobs = createMarketCacheBlobReader({ root, runGit: fake.runGit, timeoutMs: 1000 });
      expect(await blobs.read(gitSource(), COMMIT, FILE)).toEqual({ state: 'text', text: '# 说明\n' });
      expect(fake.calls).toEqual([['show', `${COMMIT}:${FILE}`]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('浅克隆里没有这个 commit → fetch 回来再读', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-cache-blob-'));
    let fetched = false;
    const fake = fakeGit((args) => {
      if (args[0] === 'show') {
        return fetched
          ? { exitCode: 0, stdout: 'ok' }
          : { exitCode: 128, stderr: 'fatal: invalid object name' };
      }
      if (args[0] === 'cat-file') return { exitCode: fetched ? 0 : 1 };
      if (args[0] === 'fetch') {
        fetched = true;
        return { exitCode: 0 };
      }
      return { exitCode: 1, stderr: 'unexpected' };
    });
    try {
      const blobs = createMarketCacheBlobReader({ root, runGit: fake.runGit, timeoutMs: 1000 });
      expect(await blobs.read(gitSource(), COMMIT, FILE)).toEqual({ state: 'text', text: 'ok' });
      expect(fake.calls.filter((args) => args[0] === 'fetch')).toEqual([
        ['fetch', '--depth', '1', 'origin', COMMIT],
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('★ 补取 commit 撞上残留的锁：清掉锁重试一次就读到', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-cache-blob-'));
    const repo = marketSourcePathsOf(root, gitSource()).repo;
    mkdirSync(repo, { recursive: true });
    const lock = join(repo, 'shallow.lock');
    writeFileSync(lock, 'sha\n', 'utf8');
    const stamp = new Date(Date.now() - 60_000);
    utimesSync(lock, stamp, stamp);
    let fetches = 0;
    const fake = fakeGit((args) => {
      if (args[0] === 'show') {
        return fetches === 0
          ? { exitCode: 128, stderr: 'fatal: invalid object name' }
          : { exitCode: 0, stdout: 'ok' };
      }
      if (args[0] === 'cat-file') return { exitCode: 1 };
      if (args[0] === 'fetch') {
        fetches += 1;
        return fetches === 1
          ? { exitCode: 128, stderr: `fatal: Unable to create '${lock}': File exists.` }
          : { exitCode: 0 };
      }
      return { exitCode: 1, stderr: 'unexpected' };
    });
    try {
      const blobs = createMarketCacheBlobReader({
        root,
        runGit: fake.runGit,
        timeoutMs: 1000,
        now: () => Date.now(),
      });
      expect(await blobs.read(gitSource(), COMMIT, FILE)).toEqual({ state: 'text', text: 'ok' });
      expect(fetches).toBe(2);
      expect(existsSync(lock)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('commit 在但文件不在 → missing，不补取', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-cache-blob-'));
    const fake = fakeGit((args) => {
      if (args[0] === 'cat-file') return { exitCode: 0 };
      return { exitCode: 128, stderr: `fatal: path '${FILE}' does not exist in '${COMMIT}'` };
    });
    try {
      const blobs = createMarketCacheBlobReader({ root, runGit: fake.runGit, timeoutMs: 1000 });
      const blob = await blobs.read(gitSource(), COMMIT, FILE);
      expect(blob.state).toBe('missing');
      if (blob.state !== 'missing') return;
      expect(blob.detail).toContain(FILE);
      expect(fake.calls.some((args) => args[0] === 'fetch')).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('读不动仓库 → unavailable，并带上分好的类', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-cache-blob-'));
    const fake = fakeGit(() => ({
      exitCode: 128,
      stderr: 'Permission denied (publickey).\nfatal: Could not read from remote repository.',
    }));
    try {
      const blobs = createMarketCacheBlobReader({ root, runGit: fake.runGit, timeoutMs: 1000 });
      const blob = await blobs.read(gitSource(), COMMIT, FILE);
      expect(blob.state).toBe('unavailable');
      if (blob.state !== 'unavailable') return;
      expect(blob.problem.kind).toBe('git-auth');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('git 跑不起来时归为 git-missing，并告警一次', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-cache-blob-'));
    const warnings: string[] = [];
    const runGit: GitRunner = async () => {
      throw new Error('spawn git ENOENT');
    };
    try {
      const blobs = createMarketCacheBlobReader({
        root,
        runGit,
        timeoutMs: 1000,
        logger: { warn: (message) => warnings.push(message) },
      });
      const blob = await blobs.read(gitSource(), COMMIT, FILE);
      expect(blob.state).toBe('unavailable');
      if (blob.state !== 'unavailable') return;
      expect(blob.problem.kind).toBe('git-missing');
      expect(warnings).toHaveLength(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
