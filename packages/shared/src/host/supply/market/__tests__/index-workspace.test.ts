import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { IndexGit } from '../index-workspace.js';
import { IndexWorkspaceError, initializeIndexWorkspace } from '../index-workspace.js';

const COMMIT = 'c'.repeat(40);

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), 'wb-index-workspace-'));
}

interface FakeOptions {
  readonly hasHead?: boolean;
  readonly dirty?: string;
  readonly cloneError?: string;
  readonly remoteHead?: string;
}

function fakeGit(options: FakeOptions = {}) {
  const log: string[][] = [];
  const git: IndexGit = async (args) => {
    log.push([...args]);
    const verb = args[0];
    if (verb === 'remote') return { status: 0, stdout: 'https://github.com/demo/market.git\n', stderr: '' };
    if (verb === 'status') return { status: 0, stdout: options.dirty ?? '', stderr: '' };
    if (verb === 'rev-parse' && args[1] === '--verify') {
      return options.hasHead === false
        ? { status: 128, stdout: '', stderr: 'fatal: Needed a single revision' }
        : { status: 0, stdout: `${COMMIT}\n`, stderr: '' };
    }
    if (verb === 'rev-parse' && args[1] === '--abbrev-ref') return { status: 0, stdout: 'main\n', stderr: '' };
    if (verb === 'rev-parse') return { status: 0, stdout: `${COMMIT}\n`, stderr: '' };
    if (verb === 'symbolic-ref') return { status: 0, stdout: '', stderr: '' };
    if (verb === 'clone') {
      return options.cloneError === undefined
        ? { status: 0, stdout: '', stderr: '' }
        : { status: 128, stdout: '', stderr: options.cloneError };
    }
    if (verb === 'ls-remote') return { status: 0, stdout: `${options.remoteHead ?? COMMIT}\trefs/heads/main\n`, stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  return { git, calls: log };
}

describe('initializeIndexWorkspace', () => {
  it('已有目录初始化：迁移 legacy、补 README、提交并核对远端', async () => {
    const root = tempRoot();
    const worktree = join(root, 'repo');
    mkdirSync(join(worktree, '.git'), { recursive: true });
    writeFileSync(
      join(worktree, 'market.json'),
      JSON.stringify({ format: 1, plugins: [{ name: '@demo/old', versions: [{ version: '0.1.0', source: { type: 'npm' } }] }] }),
    );
    const fake = fakeGit();
    const result = await initializeIndexWorkspace({
      git: fake.git,
      root,
      source: { kind: 'git', url: '', localPath: worktree },
    });
    expect(result.branch).toBe('main');
    expect(result.changed).toBe(true);
    expect(result.created).toEqual(['market/@demo/old.json', 'market.json', 'market/README.md', 'README.md']);
    expect(existsSync(join(worktree, 'market.json'))).toBe(false);
    expect(existsSync(join(worktree, 'market', '@demo', 'old.json'))).toBe(true);
    expect(fake.calls.some((one) => one[0] === 'push')).toBe(true);
    expect(fake.calls.some((one) => one[0] === 'ls-remote')).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });

  it('工作区不干净时拒绝且不写文件', async () => {
    const root = tempRoot();
    const worktree = join(root, 'repo');
    mkdirSync(join(worktree, '.git'), { recursive: true });
    const fake = fakeGit({ dirty: ' M a\n' });
    await expect(
      initializeIndexWorkspace({ git: fake.git, root, source: { kind: 'git', url: '', localPath: worktree } }),
    ).rejects.toThrow(/未提交改动/);
    expect(existsSync(join(worktree, 'market'))).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });

  it('远端核对不一致时报 git-market-pushed', async () => {
    const root = tempRoot();
    const worktree = join(root, 'repo');
    mkdirSync(join(worktree, '.git'), { recursive: true });
    const fake = fakeGit({ remoteHead: 'd'.repeat(40) });
    const failure = await initializeIndexWorkspace({
      git: fake.git,
      root,
      source: { kind: 'git', url: '', localPath: worktree },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(IndexWorkspaceError);
    expect((failure as IndexWorkspaceError).code).toBe('git-market-pushed');
    rmSync(root, { recursive: true, force: true });
  });

  it('克隆被系统拦住时错误码为 sandbox', async () => {
    const root = tempRoot();
    const fake = fakeGit({ cloneError: 'fatal: could not create work tree dir: Operation not permitted' });
    const failure = await initializeIndexWorkspace({
      git: fake.git,
      root,
      source: { kind: 'git', url: 'https://github.com/demo/market.git' },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(IndexWorkspaceError);
    expect((failure as IndexWorkspaceError).code).toBe('sandbox');
    rmSync(root, { recursive: true, force: true });
  });
});
