import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { IndexGit, IndexGitResult } from '../index-workspace.js';
import {
  IndexWorkspaceError,
  forgetIndexedVersion,
  indexWorktreeOf,
  initializeIndexWorkspace,
  openIndexWorkspace,
  pushIndexCommit,
  remoteHeadOf,
  syncIndexWorkspace,
  verifyIndexPushed,
} from '../index-workspace.js';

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


const SHA = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const BASE = 'c'.repeat(40);
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Handler = (args: readonly string[], calls: string[][]) => Partial<IndexGitResult> | undefined;

function syncGit(handler: Handler) {
  const calls: string[][] = [];
  const git: IndexGit = (args, workdir) => {
    calls.push([workdir, ...args]);
    const out = handler(args, calls) ?? {};
    return { status: out.status ?? 0, stdout: out.stdout ?? '', stderr: out.stderr ?? '' };
  };
  return { git, calls };
}

function repoDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-index-sync-'));
  roots.push(dir);
  mkdirSync(join(dir, '.git'), { recursive: true });
  return dir;
}

const remoteSource = { kind: 'git' as const, url: 'https://github.com/demo/market.git', path: 'market' };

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

describe('openIndexWorkspace 事务', () => {
  it('本地仓返回 worktree、目录与分支并回报分支', async () => {
    const worktree = repoDir();
    let seen = '';
    const { git, calls } = syncGit((args) => {
      if (args[0] === 'remote' && args[1] === 'get-url') return { stdout: 'https://github.com/demo/market.git\n' };
      if (args[0] === 'rev-parse' && args[1] === '--verify') return { stdout: `${SHA}\n` };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'status') return { stdout: '' };
      return {};
    });
    const opened = await openIndexWorkspace({
      git,
      root: '/root',
      source: { kind: 'git', url: '', localPath: worktree, path: 'market' },
      onBranch: (branch) => {
        seen = branch;
      },
    });
    expect(seen).toBe('main');
    expect(opened).toEqual({ worktree, dir: 'market', branch: 'main' });
    expect(calls.some((one) => one[1] === 'status')).toBe(true);
    expect(calls.some((one) => one.includes('--branch'))).toBe(false);
  });

  it('本地路径不是 git 工作区或没有 origin 时拒绝', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'wb-index-plain-'));
    roots.push(plain);
    const { git } = syncGit(() => undefined);
    await expect(indexWorktreeOf({ git, root: '/root', source: { kind: 'git', url: '', localPath: plain } })).rejects.toThrow(
      /不是 git 工作区/,
    );
    const worktree = repoDir();
    const noOrigin = syncGit((args) =>
      args[0] === 'remote' ? { status: 2, stderr: 'no such remote' } : undefined,
    );
    await expect(
      indexWorktreeOf({ git: noOrigin.git, root: '/root', source: { kind: 'git', url: '', localPath: worktree } }),
    ).rejects.toThrow(/没有 origin 远端/);
  });

  it('远端克隆失败被系统拦住时报 sandbox，且克隆命令不带 --branch', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-index-root-'));
    roots.push(root);
    const { git, calls } = syncGit((args) => {
      if (args[0] === 'clone') return { status: 128, stderr: 'fatal: Operation not permitted' };
      return {};
    });
    const failure = await openIndexWorkspace({ git, root, source: { ...remoteSource, ref: 'main' } }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(IndexWorkspaceError);
    expect((failure as IndexWorkspaceError).code).toBe('sandbox');
    const clone = calls.find((one) => one[1] === 'clone');
    expect(clone?.slice(1, 4)).toEqual(['clone', remoteSource.url, expect.stringContaining('worktree')]);
  });

  it('空仓按 ref 创建分支，分支名不合格时拒绝', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-index-root-'));
    roots.push(root);
    const { git, calls } = syncGit((args) => {
      if (args[0] === 'clone') return {};
      if (args[0] === 'rev-parse' && args[1] === '--verify') return { status: 128, stderr: '' };
      if (args[0] === 'symbolic-ref') return { status: 1, stderr: '' };
      return {};
    });
    const opened = await openIndexWorkspace({ git, root, source: remoteSource });
    expect(opened.branch).toBe('main');
    expect(calls.some((one) => one.includes('checkout') && one.includes('-B'))).toBe(true);
    await expect(openIndexWorkspace({ git, root, source: { ...remoteSource, ref: 'bad branch' } })).rejects.toThrow(
      /分支名不合格/,
    );
    await expect(
      indexWorktreeOf({ git, root, source: { kind: 'git', url: 'not a url' } }),
    ).rejects.toThrow(/不是可用的 git 地址/);
  });

  it('脏工作区与 detached HEAD 分别给出统一错误', async () => {
    const worktree = repoDir();
    const dirty = syncGit((args) => {
      if (args[0] === 'remote') return { stdout: 'https://github.com/demo/market.git\n' };
      if (args[0] === 'rev-parse' && args[1] === '--verify') return { stdout: `${SHA}\n` };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'HEAD\n' };
      return {};
    });
    await expect(
      openIndexWorkspace({ git: dirty.git, root: '/root', source: { kind: 'git', url: '', localPath: worktree } }),
    ).rejects.toThrow(/detached HEAD/);
    const clean = syncGit((args) => {
      if (args[0] === 'remote') return { stdout: 'https://github.com/demo/market.git\n' };
      if (args[0] === 'rev-parse' && args[1] === '--verify') return { stdout: `${SHA}\n` };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'status') return { stdout: ' M a.txt\n?? b.txt\n' };
      return {};
    });
    await expect(
      openIndexWorkspace({ git: clean.git, root: '/root', source: { kind: 'git', url: '', localPath: worktree } }),
    ).rejects.toThrow(/有未提交改动/);
    const broken = syncGit((args) => {
      if (args[0] === 'remote') return { stdout: 'https://github.com/demo/market.git\n' };
      if (args[0] === 'rev-parse' && args[1] === '--verify') return { stdout: `${SHA}\n` };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'status') return { status: 1, stderr: 'boom' };
      return {};
    });
    await expect(
      openIndexWorkspace({ git: broken.git, root: '/root', source: { kind: 'git', url: '', localPath: worktree } }),
    ).rejects.toThrow(/无法读取索引仓库状态/);
  });

  it('resume 时拉取失败报 git-auth，本地仓则跳过拉取', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-index-root-'));
    roots.push(root);
    const fetched: string[][] = [];
    const remote = syncGit((args) => {
      if (args[0] === 'clone') return {};
      if (args[0] === 'rev-parse' && args[1] === '--verify') return { stdout: `${SHA}\n` };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'fetch') {
        fetched.push([...args]);
        return { status: 1, stderr: 'auth failed' };
      }
      return {};
    });
    const failure = await openIndexWorkspace({
      git: remote.git,
      root,
      source: remoteSource,
      resume: { branch: 'main' },
    }).catch((error: unknown) => error);
    expect((failure as IndexWorkspaceError).code).toBe('git-auth');
    expect(fetched).toHaveLength(1);
    const worktree = repoDir();
    const local = syncGit((args) => {
      if (args[0] === 'remote') return { stdout: 'https://github.com/demo/market.git\n' };
      if (args[0] === 'rev-parse' && args[1] === '--verify') return { stdout: `${SHA}\n` };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'checkout') return {};
      return {};
    });
    const opened = await openIndexWorkspace({
      git: local.git,
      root,
      source: { kind: 'git', url: '', localPath: worktree },
      resume: { branch: 'feat' },
    });
    expect(opened.branch).toBe('feat');
    expect(local.calls.some((one) => one[1] === 'fetch')).toBe(false);
  });
});

describe('syncIndexWorkspace、forgetIndexedVersion 与推送核对', () => {
  it('先过 guard，远端落后时快进并返回 HEAD；拉取失败报 git-auth', async () => {
    const { git, calls } = syncGit((args) => {
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: `${BASE}\n` };
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: `${NEXT}\n` };
      if (args[0] === 'merge-base') return { status: 0 };
      return {};
    });
    let guarded = false;
    const sha = await syncIndexWorkspace({
      git,
      workdir: '/w',
      branch: 'main',
      guard: () => {
        guarded = true;
      },
    });
    expect(guarded).toBe(true);
    expect(sha).toBe(BASE);
    expect(calls.some((one) => one.includes('reset'))).toBe(true);
    const blocked = syncGit(() => undefined);
    await expect(
      syncIndexWorkspace({
        git: blocked.git,
        workdir: '/w',
        branch: 'main',
        guard: () => {
          throw new Error('stop');
        },
      }),
    ).rejects.toThrow('stop');
    expect(blocked.calls).toHaveLength(0);
    const broken = syncGit((args) => (args[0] === 'fetch' ? { status: 1, stderr: 'no net' } : undefined));
    await expect(syncIndexWorkspace({ git: broken.git, workdir: '/w', branch: 'main' })).rejects.toThrow(/无法拉取/);
  });

  it('forgetIndexedVersion 保留其它版本，最后一个版本移除后删文件', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-index-forget-'));
    roots.push(dir);
    mkdirSync(join(dir, 'market'), { recursive: true });
    const file = join(dir, 'market', 'demo.json');
    writeFileSync(file, JSON.stringify({ name: 'demo', versions: [{ version: '1.0.0' }, { version: '2.0.0' }] }));
    forgetIndexedVersion(dir, 'market', 'demo', '1.0.0');
    expect(JSON.parse(readFileSync(file, 'utf8')).versions).toEqual([{ version: '2.0.0' }]);
    forgetIndexedVersion(dir, 'market', 'demo', '2.0.0');
    expect(existsSync(file)).toBe(false);
    forgetIndexedVersion(dir, 'market', 'missing', '1.0.0');
  });

  it('pushIndexCommit 非快进时重放写入并重试，成功后回报提交与推送', async () => {
    let pushCount = 0;
    let commitCount = 0;
    let origin = BASE;
    const { git, calls } = syncGit((args) => {
      if (args[0] === 'push') {
        pushCount += 1;
        if (pushCount === 1) return { status: 1, stderr: 'rejected non-fast-forward' };
        return {};
      }
      if (args[0] === 'fetch') return {};
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: `${origin}\n` };
      if (args[0] === 'merge-base') return { status: 0 };
      if (args[0] === 'reset') return {};
      if (args.includes('commit')) {
        commitCount += 1;
        origin = commitCount === 1 ? NEXT : 'd'.repeat(40);
        return {};
      }
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: `${origin}\n` };
      return {};
    });
    const writes: number[] = [];
    const commits: string[] = [];
    const pushed: string[] = [];
    const sha = await pushIndexCommit({
      git,
      workdir: '/w',
      branch: 'main',
      baseSha: BASE,
      identity: { name: 'Probe', email: 'probe@example.com' },
      message: 'update',
      write: () => {
        writes.push(writes.length + 1);
      },
      onCommit: (one) => {
        commits.push(one);
      },
      onPushed: (one) => {
        pushed.push(one);
      },
    });
    expect(writes).toEqual([1, 2]);
    expect(commits).toHaveLength(2);
    expect(pushed).toEqual([sha]);
    expect(calls.some((one) => one.includes('add') && one.includes('-A'))).toBe(true);
    expect(calls.some((one) => one.includes('user.name=Probe'))).toBe(true);
  });

  it('推送持续被拒时经 describe 报受保护原因；verify 核对远端一致', async () => {
    const protectedGit = syncGit((args) => {
      if (args[0] === 'push') return { status: 1, stderr: 'rejected' };
      if (args[0] === 'fetch') return {};
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: `${BASE}\n` };
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: `${BASE}\n` };
      if (args.includes('commit')) return {};
      return {};
    });
    let described: { code: string; reason: string } | undefined;
    await expect(
      pushIndexCommit({
        git: protectedGit.git,
        workdir: '/w',
        branch: 'main',
        baseSha: BASE,
        message: 'm',
        write: () => {},
        describe: (input) => {
          described = { code: input.code, reason: input.reason };
          return new IndexWorkspaceError(input.reason, input.code);
        },
      }),
    ).rejects.toThrow(IndexWorkspaceError);
    expect(described?.code).toBe('git-market-protected');
    const verifyGit = syncGit((args) => {
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: `${SHA}\n` };
      if (args[0] === 'ls-remote') return { stdout: `${SHA}\trefs/heads/main\n` };
      return {};
    });
    await expect(remoteHeadOf({ git: verifyGit.git, workdir: '/w', branch: 'main' })).resolves.toBe(SHA);
    await expect(
      verifyIndexPushed({
        git: verifyGit.git,
        workdir: '/w',
        branch: 'main',
        describe: () => new Error('mismatch'),
      }),
    ).resolves.toBe(SHA);
    const mismatch = syncGit((args) => {
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: `${SHA}\n` };
      if (args[0] === 'ls-remote') return { stdout: `${NEXT}\trefs/heads/main\n` };
      return {};
    });
    await expect(
      verifyIndexPushed({
        git: mismatch.git,
        workdir: '/w',
        branch: 'main',
        describe: (input) => new Error(`mismatch ${input.headSha} ${input.remoteHead}`),
      }),
    ).rejects.toThrow(/mismatch/);
  });
});
