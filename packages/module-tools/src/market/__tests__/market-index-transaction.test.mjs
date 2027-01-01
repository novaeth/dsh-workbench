import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';
import { marketSourceKey } from '@dsh-workbench/shared/host-internal/supply';
import {
  MarketIndexError,
  assertClean,
  currentBranch,
  failureEnvelopeOf,
  forgetIndexedVersion,
  openIndexWorkspace,
  pushIndexCommit,
  remoteHeadOf,
  revOf,
  runGit,
  shortOf,
  syncIndexWorkspace,
  tailOf,
  verifyIndexPushed,
} from '../market-index-transaction.mjs';

const SHA = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const BASE = 'c'.repeat(40);
const roots = [];

function scripted(handler) {
  const calls = [];
  const exec = (cmd, argv, opts) => {
    const raw = [...argv];
    const args = argv.slice(2);
    calls.push({ cmd, args, raw, opts });
    const out = handler(args, calls) ?? {};
    return { status: out.status ?? 0, stdout: out.stdout ?? '', stderr: out.stderr ?? '' };
  };
  exec.calls = calls;
  return exec;
}

function gitHome(source) {
  const home = mkdtempSync(join(tmpdir(), 'wb-index-tx-'));
  roots.push(home);
  const base = join(workbenchRootOf(home), 'market-index', marketSourceKey(source));
  mkdirSync(join(base, 'worktree'), { recursive: true });
  return { home, workdir: join(base, 'worktree') };
}

const localPlan = { source: { kind: 'git', url: 'https://git.example.com/m.git', localPath: '/tmp/index', path: 'market' } };
const remoteSource = { kind: 'git', url: 'https://git.example.com/m.git', path: 'market' };

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('tailOf 与 shortOf 摘要', async () => {
  it('取最后四条非空行，短 sha 截七位', async () => {
    expect(tailOf('a\n\nb\nc\nd\ne\n')).toBe('b | c | d | e');
    expect(shortOf(SHA)).toBe('aaaaaaa');
    expect(shortOf('abc')).toBe('abc');
    expect(shortOf(undefined)).toBe('');
  });
});

describe('runGit 与分支读取', async () => {
  it('runGit 把工作目录放在 -C 后；detached HEAD 与空分支分别报错', async () => {
    const exec = scripted((args) => {
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'HEAD\n' };
      if (args[0] === 'rev-parse') return { status: 1, stdout: '' };
      return { stdout: '' };
    });
    expect(runGit(exec, '/w', ['status']).status).toBe(0);
    expect(exec.calls[0].raw).toEqual(['-C', '/w', 'status']);
    await expect(currentBranch(exec, '/w')).rejects.toThrow(MarketIndexError);
    expect(revOf(exec, '/w', 'HEAD')).toBe('');
  });

  it('revOf 在失败时返回空串，成功时取修订号', async () => {
    const failing = scripted(() => ({ status: 128, stdout: SHA }));
    expect(revOf(failing, '/w', 'HEAD')).toBe('');
    const ok = scripted(() => ({ stdout: `${SHA}\n` }));
    expect(revOf(ok, '/w', 'HEAD')).toBe(SHA);
  });

  it('remoteHeadOf 解析 ls-remote 第一行，失败时报无法核对', async () => {
    const good = scripted(() => ({ stdout: `${SHA}\trefs/heads/main\n` }));
    await expect(remoteHeadOf(good, '/w', 'main')).resolves.toBe(SHA);
    const bad = scripted(() => ({ status: 1, stderr: 'boom' }));
    await expect(remoteHeadOf(bad, '/w', 'main')).rejects.toThrow(/无法核对远端分支 main/);
  });
});

describe('assertClean 检查工作区', async () => {
  it('脏工作区点名前三条，读取失败报无法读取', async () => {
    const dirty = scripted(() => ({ stdout: ' M a\n?? b\n?? c\n?? d\n' }));
    await expect(assertClean(dirty, '/w')).rejects.toThrow(/索引仓库的工作区不干净：有未提交改动（M a、\?\? b、\?\? c）/);
    const failing = scripted(() => ({ status: 1, stderr: 'not a repo' }));
    await expect(assertClean(failing, '/w')).rejects.toThrow(/无法读取索引仓库状态/);
    const clean = scripted(() => ({ stdout: '\n' }));
    await expect(assertClean(clean, '/w')).resolves.toBeUndefined();
  });
});

describe('openIndexWorkspace 打开索引仓', async () => {
  it('本地仓按当前分支返回基点，先校验干净再同步工作区', async () => {
    const worktree = mkdtempSync(join(tmpdir(), 'wb-index-local-'));
    roots.push(worktree);
    mkdirSync(join(worktree, '.git'), { recursive: true });
    const exec = scripted((args) => {
      if (args[0] === 'remote' && args[1] === 'get-url') return { stdout: 'https://git.example.com/m.git\n' };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: SHA };
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: SHA };
      return {};
    });
    let seen = '';
    const opened = await openIndexWorkspace({
      plan: { source: { ...localPlan.source, localPath: worktree } },
      exec,
      home: '/home',
      onBranch: (branch) => {
        seen = branch;
      },
    });
    expect(seen).toBe('main');
    expect(opened.workdir).toBe(worktree);
    expect(opened.branch).toBe('main');
    expect(opened.dir).toBeTypeOf('string');
    expect(exec.calls.some((one) => one.args[0] === 'status')).toBe(true);
    expect(exec.calls.some((one) => one.args[0] === 'fetch')).toBe(false);
  });

  it('syncIndexWorkspace 先过 guard 再同步远端并返回基点', async () => {
    const exec = scripted((args) => {
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: SHA };
      return {};
    });
    let guarded = '';
    const baseSha = await syncIndexWorkspace({
      exec,
      workdir: '/w',
      branch: 'main',
      guard: () => {
        guarded = 'called';
      },
    });
    expect(guarded).toBe('called');
    expect(baseSha).toBe(SHA);
    expect(exec.calls.some((one) => one.args[0] === 'fetch' && one.args[1] === 'origin')).toBe(true);

    const blocked = scripted(() => ({}));
    await expect(
      syncIndexWorkspace({
        exec: blocked,
        workdir: '/w',
        branch: 'main',
        guard: () => {
          throw new MarketIndexError('缺发布者', 'market-owner');
        },
      }),
    ).rejects.toThrow(MarketIndexError);
    expect(blocked.calls).toHaveLength(0);
  });

  it('forgetIndexedVersion 移除该版本，最后一个版本移除后删掉条目文件', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wb-index-forget-'));
    roots.push(dir);
    mkdirSync(join(dir, 'market'), { recursive: true });
    const file = join(dir, 'market', 'demo.json');
    writeFileSync(file, JSON.stringify({ name: 'demo', versions: [{ version: '1.0.0' }, { version: '2.0.0' }] }));
    forgetIndexedVersion(dir, 'market', 'demo', '1.0.0');
    expect(JSON.parse(readFileSync(file, 'utf8')).versions).toEqual([{ version: '2.0.0' }]);
    forgetIndexedVersion(dir, 'market', 'demo', '2.0.0');
    expect(existsSync(file)).toBe(false);
    expect(() => forgetIndexedVersion(dir, 'market', 'ghost', '1.0.0')).not.toThrow();
  });

  it('plan 指定 ref 时优先，resume 走拉取与清理并跳过干净校验', async () => {
    const source = { ...remoteSource, ref: 'release' };
    const { home } = gitHome(source);
    const exec = scripted((args) => {
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: NEXT };
      return {};
    });
    let seen = '';
    const opened = await openIndexWorkspace({
      plan: { source },
      exec,
      home,
      resume: { branch: 'ignored' },
      resumePaths: ['market/modules/demo', 'market/plugins'],
      onBranch: (branch) => {
        seen = branch;
      },
    });
    expect(seen).toBe('release');
    expect(opened.branch).toBe('release');
    const args = exec.calls.map((one) => one.args);
    expect(args.some((one) => one[0] === 'status')).toBe(false);
    expect(args.some((one) => one[0] === 'reset' && one[1] === '--hard' && one[2] === 'origin/release')).toBe(true);
    expect(args.find((one) => one[0] === 'clean')).toEqual([
      'clean',
      '-fd',
      '--',
      'market/modules/demo',
      'market/plugins',
    ]);
  });

  it('本地仓 resume 不做拉取、重置与清理', async () => {
    const worktree = mkdtempSync(join(tmpdir(), 'wb-index-local-'));
    roots.push(worktree);
    mkdirSync(join(worktree, '.git'), { recursive: true });
    const exec = scripted((args) => {
      if (args[0] === 'remote' && args[1] === 'get-url') return { stdout: 'https://git.example.com/m.git\n' };
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: SHA };
      return {};
    });
    const opened = await openIndexWorkspace({
      plan: { source: { ...localPlan.source, localPath: worktree } },
      exec,
      home: '/home',
      resume: { branch: 'main' },
      resumePaths: ['market/plugins'],
    });
    expect(opened.branch).toBe('main');
    const verbs = exec.calls.map((one) => one.args[0]);
    expect(verbs).not.toContain('fetch');
    expect(verbs).not.toContain('reset');
    expect(verbs).not.toContain('clean');
    expect(verbs).not.toContain('status');
  });

  it('resume 拉取失败报 git-auth 且分支已经上报', async () => {
    const { home } = gitHome(remoteSource);
    const exec = scripted((args) => {
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { stdout: 'main\n' };
      if (args[0] === 'fetch') return { status: 1, stderr: 'denied' };
      return {};
    });
    let seen = '';
    await expect(
      openIndexWorkspace({
        plan: { source: remoteSource },
        exec,
        home,
        resume: {},
        onBranch: (branch) => {
          seen = branch;
        },
      }),
    ).rejects.toThrow(/继续运行前无法拉取索引仓库的远端 main/);
    expect(seen).toBe('main');
  });
});

describe('pushIndexCommit 与推送重试', async () => {
  it('一次成功：写入后提交、回传 sha、推送后上报', async () => {
    const exec = scripted((args) => {
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { stdout: SHA };
      return {};
    });
    const events = [];
    const sha = await pushIndexCommit({
      exec,
      workdir: '/w',
      branch: 'main',
      baseSha: BASE,
      write: () => events.push('write'),
      message: 'chore(market): demo@1.0.0',
      identity: { name: 'Bot', email: 'bot@example.com' },
      onCommit: (value) => events.push(`commit:${value}`),
      onPushed: (value) => events.push(`push:${value}`),
    });
    expect(sha).toBe(SHA);
    expect(events).toEqual(['write', `commit:${SHA}`, `push:${SHA}`]);
    expect(exec.calls.some((one) => one.args.includes('user.name=Bot'))).toBe(true);
    expect(exec.calls.some((one) => one.args[0] === 'push' && one.args[1] === 'origin')).toBe(true);
  });

  it('首次推送被拒且远端前进时重置后重做一次', async () => {
    let pushAttempts = 0;
    let commitRound = 0;
    const exec = scripted((args) => {
      if (args[0] === 'rev-parse' && args[1] === 'HEAD') {
        commitRound += 1;
        return { stdout: commitRound === 1 ? SHA : NEXT };
      }
      if (args[0] === 'push') {
        pushAttempts += 1;
        return pushAttempts === 1 ? { status: 1, stderr: 'rejected' } : {};
      }
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: NEXT };
      if (args[0] === 'merge-base') return { status: 0 };
      return {};
    });
    let writes = 0;
    const committed = [];
    const sha = await pushIndexCommit({
      exec,
      workdir: '/w',
      branch: 'main',
      baseSha: BASE,
      write: () => {
        writes += 1;
      },
      message: 'chore(market): demo@1.0.0',
      onCommit: (value) => committed.push(value),
    });
    expect(writes).toBe(2);
    expect(committed).toEqual([SHA, NEXT]);
    expect(sha).toBe(NEXT);
  });

  it('远端历史被改写、分支受保护、拉取失败分别给出结构化错误', async () => {
    const rewritten = scripted((args) => {
      if (args[0] === 'push') return { status: 1, stderr: 'non-fast-forward' };
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: NEXT };
      if (args[0] === 'merge-base') return { status: 1 };
      return { stdout: SHA };
    });
    await expect(
      pushIndexCommit({
        exec: rewritten,
        workdir: '/w',
        branch: 'main',
        baseSha: BASE,
        write: () => {},
        message: 'm',
      }),
    ).rejects.toThrow(/远端 main 的历史被改写过/);

    const protectedBranch = scripted((args) => {
      if (args[0] === 'push') return { status: 1, stderr: 'protected' };
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: BASE };
      if (args[0] === 'merge-base') return { status: 0 };
      return { stdout: SHA };
    });
    try {
      await pushIndexCommit({
        exec: protectedBranch,
        workdir: '/w',
        branch: 'main',
        baseSha: BASE,
        write: () => {},
        message: 'm',
      });
      throw new Error('应当失败');
    } catch (error) {
      expect(error).toBeInstanceOf(MarketIndexError);
      expect(error.step).toBe('git-market-protected');
    }

    const auth = scripted((args) => {
      if (args[0] === 'push') return { status: 1, stderr: 'denied' };
      if (args[0] === 'fetch') return { status: 1, stderr: 'auth' };
      return { stdout: SHA };
    });
    try {
      await pushIndexCommit({
        exec: auth,
        workdir: '/w',
        branch: 'main',
        baseSha: BASE,
        write: () => {},
        message: 'm',
      });
      throw new Error('应当失败');
    } catch (error) {
      expect(error.step).toBe('git-auth');
    }
  });

  it('describe 收到 code、reason 与本地 commit，用来拼场景文案', async () => {
    const exec = scripted((args) => {
      if (args[0] === 'push') return { status: 1, stderr: 'denied' };
      if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { stdout: BASE };
      if (args[0] === 'merge-base') return { status: 0 };
      return { stdout: SHA };
    });
    let seen;
    try {
      await pushIndexCommit({
        exec,
        workdir: '/w',
        branch: 'main',
        baseSha: BASE,
        write: () => {},
        message: 'm',
        describe: (input) => {
          seen = input;
          return new MarketIndexError(`自定义：${input.reason}`, input.code, 'cmd');
        },
      });
      throw new Error('应当失败');
    } catch (error) {
      expect(error.message).toContain('自定义：');
      expect(error.command).toBe('cmd');
    }
    expect(seen.sha).toBe(SHA);
    expect(seen.reason).toBe('denied');
    expect(seen.code).toBe('git-market-protected');
  });
});

describe('verifyIndexPushed 核对远端', async () => {
  it('一致返回 head；不一致与空 head 走 describe', async () => {
    const same = scripted((args) => ({ stdout: args[0] === 'ls-remote' ? `${SHA}\trefs/heads/main\n` : SHA }));
    await expect(verifyIndexPushed({ exec: same, workdir: '/w', branch: 'main', describe: () => new Error('x') })).resolves.toBe(SHA);

    const behind = scripted((args) => ({ stdout: args[0] === 'ls-remote' ? `${NEXT}\trefs/heads/main\n` : SHA }));
    let seen;
    await expect(
      verifyIndexPushed({
        exec: behind,
        workdir: '/w',
        branch: 'main',
        describe: (input) => {
          seen = input;
          return new MarketIndexError('远端不一致', 'git-market-pushed');
        },
      }),
    ).rejects.toThrow(/远端不一致/);
    expect(seen).toEqual({ headSha: SHA, remoteHead: NEXT });

    const empty = scripted((args) => ({ stdout: args[0] === 'ls-remote' ? `${SHA}\trefs/heads/main\n` : '' }));
    let thrown;
    await expect(
      verifyIndexPushed({
        exec: empty,
        workdir: '/w',
        branch: 'main',
        describe: (input) => {
          thrown = input;
          return new MarketIndexError('本地没有提交', 'git-market-pushed');
        },
      }),
    ).rejects.toThrow(/本地没有提交/);
    expect(thrown).toEqual({ headSha: '', remoteHead: SHA });
  });
});

describe('failureEnvelopeOf', async () => {
  it('失败信封保留 base 并带上错误 step 与消息，非 MarketIndexError 不设 code', async () => {
    const failed = failureEnvelopeOf(new MarketIndexError('坏了', 'git-auth'), { url: 'u', branch: 'main' }, 'index');
    expect(failed).toEqual({ url: 'u', branch: 'main', updated: false, phase: 'index', code: 'git-auth', reason: '坏了' });
    const plain = failureEnvelopeOf(new Error('普通错误'), { entry: 'x' }, 'start');
    expect(plain.code).toBeUndefined();
    expect(plain.reason).toBe('普通错误');
    expect(failureEnvelopeOf('文本错误', {}, 'artifacts').reason).toBe('文本错误');
  });

});
