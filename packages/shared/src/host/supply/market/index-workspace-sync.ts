import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { IndexSourceSpec } from '../../../contract/protocol/market-index.js';
import { marketBranchOk } from '../../../lib/market-index.js';
import { writeTextFile } from '../../runtime/fs/fs-write.js';
import { marketIndexDirOf } from './market-index-parse.js';
import { IndexWorkspaceError, isGithub, remoteHeadTextOf, sandboxOf, sourceTargetOf, tailOf } from './index-workspace-base.js';
import type { IndexGitResult } from './index-workspace-base.js';

export type IndexGitSync = (args: readonly string[], workdir: string) => IndexGitResult;

export type IndexErrorFactory = (message: string, code: string, command?: string) => Error;

export interface IndexWorktreeInput {
  readonly git: IndexGitSync;
  readonly root: string;
  readonly source: IndexSourceSpec;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexWorkspaceOpenInput {
  readonly git: IndexGitSync;
  readonly root: string;
  readonly source: IndexSourceSpec;
  readonly resume?: { readonly branch?: string };
  readonly resumePaths?: readonly string[];
  readonly onBranch?: (branch: string) => void;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexWorkspaceOpenResult {
  readonly worktree: string;
  readonly dir: string;
  readonly branch: string;
}

export interface IndexWorkspaceSyncInput {
  readonly git: IndexGitSync;
  readonly workdir: string;
  readonly branch: string;
  readonly guard?: () => void;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexCommitInput {
  readonly git: IndexGitSync;
  readonly workdir: string;
  readonly message: string;
  readonly identity?: { readonly name: string; readonly email?: string };
  readonly errorOf?: IndexErrorFactory;
  readonly errorCode?: string;
}

export interface IndexPushInput {
  readonly git: IndexGitSync;
  readonly workdir: string;
  readonly branch: string;
  readonly baseSha: string;
  readonly write: () => void;
  readonly message: string;
  readonly identity?: { readonly name: string; readonly email?: string };
  readonly onCommit?: (sha: string) => void;
  readonly onPushed?: (sha: string) => void;
  readonly describe?: (input: { readonly code: string; readonly reason: string; readonly sha: string }) => Error;
  readonly errorOf?: IndexErrorFactory;
  readonly errorCode?: string;
}

export interface IndexVerifyInput {
  readonly git: IndexGitSync;
  readonly workdir: string;
  readonly branch: string;
  readonly describe: (input: { readonly headSha: string; readonly remoteHead: string }) => Error;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexRemoteHeadInput {
  readonly git: IndexGitSync;
  readonly workdir: string;
  readonly branch: string;
  readonly errorOf?: IndexErrorFactory;
}

function fail(errorOf: IndexErrorFactory | undefined, message: string, code: string, command?: string): never {
  throw errorOf === undefined ? new IndexWorkspaceError(message, code, command) : errorOf(message, code, command);
}

function syncResult(git: IndexGitSync, args: readonly string[], workdir: string): IndexGitResult {
  return git(args, workdir);
}

function syncRev(git: IndexGitSync, workdir: string, ref: string): string {
  const result = syncResult(git, ['rev-parse', ref], workdir);
  return result.status === 0 ? result.stdout.trim() : '';
}

function syncHasHead(git: IndexGitSync, workdir: string): boolean {
  return syncResult(git, ['rev-parse', '--verify', 'HEAD'], workdir).status === 0;
}

function syncCurrentBranch(git: IndexGitSync, workdir: string, errorOf?: IndexErrorFactory): string {
  const result = syncResult(git, ['rev-parse', '--abbrev-ref', 'HEAD'], workdir);
  const branch = result.status === 0 ? result.stdout.trim() : '';
  if (branch === '' || branch === 'HEAD') {
    fail(
      errorOf,
      '索引仓库不在一个分支上（detached HEAD）—— 请切回分支后重试',
      'index-write',
    );
  }
  return branch;
}

function syncAssertClean(git: IndexGitSync, workdir: string, errorOf?: IndexErrorFactory): void {
  const status = syncResult(git, ['status', '--porcelain', '--untracked-files=all'], workdir);
  if (status.status !== 0) {
    fail(errorOf, `无法读取索引仓库状态：${tailOf(status.stderr)}`, 'index-write');
  }
  const dirty = status.stdout.trim();
  if (dirty !== '') {
    fail(
      errorOf,
      `索引仓库的工作区不干净：有未提交改动（${dirty.split('\n').slice(0, 3).join('、')}）—— 请先提交或暂存，再发布`,
      'index-write',
    );
  }
}

function syncWorktreeOf(input: IndexWorktreeInput): { readonly worktree: string; readonly url: string } {
  const localPath = (input.source.localPath ?? '').trim();
  if (localPath !== '') {
    const worktree = resolve(localPath);
    if (!existsSync(join(worktree, '.git'))) {
      fail(input.errorOf, `不是 git 工作区：${worktree}`, 'index-init');
    }
    const origin = syncResult(input.git, ['remote', 'get-url', 'origin'], worktree);
    const url = origin.status === 0 ? origin.stdout.trim() : '';
    if (origin.status !== 0 || url === '') {
      fail(input.errorOf, `索引目录没有 origin 远端：${worktree}`, 'index-init');
    }
    return { worktree, url };
  }
  const target = sourceTargetOf(input.source, input.root);
  if ('error' in target) fail(input.errorOf, target.error, 'index-init');
  const { url, base, worktree } = target;
  if (existsSync(worktree)) return { worktree, url };
  mkdirSync(base, { recursive: true });
  const cloned = syncResult(input.git, ['clone', url, worktree], input.root);
  if (cloned.status !== 0) {
    const text = `${cloned.stdout}\n${cloned.stderr}`;
    rmSync(worktree, { recursive: true, force: true });
    if (sandboxOf(text)) fail(input.errorOf, `索引仓库无法克隆：${tailOf(text)}`, 'sandbox');
    fail(input.errorOf, `索引仓库无法克隆：${tailOf(text)}`, 'index-init', `git clone ${url} ${worktree}`);
  }
  return { worktree, url };
}

function syncBranchOf(
  git: IndexGitSync,
  worktree: string,
  url: string,
  asked: string,
  errorOf?: IndexErrorFactory,
): { readonly branch: string; readonly head: boolean } {
  if (asked !== '' && !marketBranchOk(asked)) {
    fail(errorOf, `分支名不合格：${asked}`, 'index-init');
  }
  const head = syncHasHead(git, worktree);
  if (head) {
    const current = syncCurrentBranch(git, worktree, errorOf);
    if (asked !== '' && asked !== current) {
      const checked = syncResult(git, ['checkout', asked], worktree);
      if (checked.status !== 0) {
        fail(errorOf, `这个仓库没有分支 ${asked}（当前 ${current}）`, 'index-init');
      }
      return { branch: asked, head };
    }
    return { branch: current, head };
  }
  let branch = asked;
  if (branch === '') {
    const symref = syncResult(git, ['symbolic-ref', '--short', 'HEAD'], worktree);
    const fallback = symref.status === 0 ? symref.stdout.trim() : '';
    if (fallback !== '') branch = fallback;
    else if (isGithub(url)) branch = 'main';
    else fail(errorOf, '空仓库需要先确定创建哪个分支：用 --ref <分支> 指定（例如 main / master）。', 'index-init');
  }
  const created = syncResult(git, ['checkout', '-B', branch], worktree);
  if (created.status !== 0) {
    fail(errorOf, `创建分支 ${branch} 失败：${tailOf(created.stderr)}`, 'index-init');
  }
  return { branch, head };
}

export function indexWorktreeOf(input: IndexWorktreeInput): string {
  return syncWorktreeOf(input).worktree;
}

export interface IndexBranchInput {
  readonly git: IndexGitSync;
  readonly workdir: string;
  readonly errorOf?: IndexErrorFactory;
}

export function indexCurrentBranch(input: IndexBranchInput): string {
  return syncCurrentBranch(input.git, input.workdir, input.errorOf);
}

export function assertIndexClean(input: IndexBranchInput): void {
  syncAssertClean(input.git, input.workdir, input.errorOf);
}

function prepareResume(
  input: IndexWorkspaceOpenInput,
  worktree: string,
  branch: string,
  paths: readonly string[],
): void {
  if (input.source.localPath !== undefined) return;
  const fetched = syncResult(input.git, ['fetch', 'origin', branch], worktree);
  if (fetched.status !== 0) {
    fail(
      input.errorOf,
      `继续运行前无法拉取索引仓库的远端 ${branch}：${tailOf(`${fetched.stdout}\n${fetched.stderr}`)} —— 本地镜像可能落后，请先恢复网络或凭据后再 resume`,
      'git-auth',
      `git -C ${worktree} fetch origin ${branch}`,
    );
  }
  syncResult(input.git, ['reset', '--hard', `origin/${branch}`], worktree);
  syncResult(input.git, ['clean', '-fd', '--', ...paths], worktree);
}

export function openIndexWorkspace(input: IndexWorkspaceOpenInput): IndexWorkspaceOpenResult {
  const { worktree, url } = syncWorktreeOf(input);
  const dir = marketIndexDirOf(input.source.path);
  const asked = (input.source.ref ?? input.resume?.branch ?? '').trim();
  const { branch } = syncBranchOf(input.git, worktree, url, asked, input.errorOf);
  input.onBranch?.(branch);
  if (input.resume !== undefined) prepareResume(input, worktree, branch, input.resumePaths ?? []);
  else syncAssertClean(input.git, worktree, input.errorOf);
  return { worktree, dir, branch };
}

export function syncIndexWorkspace(input: IndexWorkspaceSyncInput): string {
  input.guard?.();
  const fetched = syncResult(input.git, ['fetch', 'origin', input.branch], input.workdir);
  if (fetched.status !== 0) {
    fail(
      input.errorOf,
      `无法拉取索引仓库的远端 ${input.branch}：${tailOf(`${fetched.stdout}\n${fetched.stderr}`)}`,
      'git-auth',
      `git -C ${input.workdir} fetch origin ${input.branch}`,
    );
  }
  const head = syncRev(input.git, input.workdir, 'HEAD');
  const remote = syncRev(input.git, input.workdir, `origin/${input.branch}`);
  if (head !== '' && remote !== '' && head !== remote) {
    const behind = syncResult(
      input.git,
      ['merge-base', '--is-ancestor', head, `origin/${input.branch}`],
      input.workdir,
    );
    if (behind.status === 0) {
      syncResult(input.git, ['reset', '--hard', `origin/${input.branch}`], input.workdir);
    }
  }
  return syncRev(input.git, input.workdir, 'HEAD');
}

export function forgetIndexedVersion(workdir: string, dir: string, name: string, version: string): void {
  const file = join(workdir, dir, `${name}.json`);
  if (!existsSync(file)) return;
  const kept = JSON.parse(readFileSync(file, 'utf8'));
  const versions = (Array.isArray(kept.versions) ? kept.versions : []).filter(
    (one: { version?: string } | undefined) => one?.version !== version,
  );
  if (versions.length === 0) rmSync(file, { force: true });
  else writeTextFile(file, `${JSON.stringify({ ...kept, versions }, null, 2)}\n`);
}

function syncCommit(input: IndexCommitInput): string {
  const added = syncResult(input.git, ['add', '-A'], input.workdir);
  if (added.status !== 0) {
    fail(
      input.errorOf,
      `git add 失败：${tailOf(`${added.stdout}\n${added.stderr}`)}`,
      input.errorCode ?? 'index-write',
    );
  }
  const who: string[] = [];
  if (input.identity !== undefined) {
    who.push('-c', `user.name=${input.identity.name}`);
    if (input.identity.email !== undefined) who.push('-c', `user.email=${input.identity.email}`);
  }
  const committed = syncResult(input.git, [...who, 'commit', '-m', input.message], input.workdir);
  const text = `${committed.stdout}\n${committed.stderr}`;
  if (committed.status !== 0 && !/nothing to commit|no changes added|无文件要提交/i.test(text)) {
    fail(input.errorOf, `git commit 失败：${tailOf(text)}`, input.errorCode ?? 'index-write');
  }
  return syncRev(input.git, input.workdir, 'HEAD');
}

interface ReplicateResult {
  readonly ok: boolean;
  readonly sha: string;
  readonly code?: string;
  readonly reason?: string;
}

function replicatePush(
  input: IndexPushInput,
  redo: () => string,
): ReplicateResult {
  let last = '';
  let sha = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    sha = redo();
    const pushed = syncResult(
      input.git,
      ['push', 'origin', `HEAD:refs/heads/${input.branch}`],
      input.workdir,
    );
    if (pushed.status === 0) return { ok: true, sha };
    last = tailOf(`${pushed.stdout}\n${pushed.stderr}`);
    const fetched = syncResult(input.git, ['fetch', 'origin', input.branch], input.workdir);
    if (fetched.status !== 0) return { ok: false, sha, code: 'git-auth', reason: last };
    const remote = syncRev(input.git, input.workdir, `origin/${input.branch}`);
    const ancestor =
      input.baseSha === '' ||
      syncResult(
        input.git,
        ['merge-base', '--is-ancestor', input.baseSha, `origin/${input.branch}`],
        input.workdir,
      ).status === 0;
    if (!ancestor) {
      return {
        ok: false,
        sha,
        code: 'git-market-rewritten',
        reason: `远端 ${input.branch} 的历史被改写过（本地基点不在它的祖先里）—— 不会自动合并：${last}`,
      };
    }
    if (remote === '' || remote === input.baseSha) {
      return { ok: false, sha, code: 'git-market-protected', reason: last };
    }
    const reset = syncResult(input.git, ['reset', '--hard', `origin/${input.branch}`], input.workdir);
    if (reset.status !== 0) {
      return {
        ok: false,
        sha,
        code: 'index-write',
        reason: `同步远端失败：${tailOf(reset.stderr)}`,
      };
    }
  }
  return {
    ok: false,
    sha,
    code: 'index-write',
    reason: `远端持续变化，重试 3 次仍未成功（${last}）—— 请稍后重试`,
  };
}

export function pushIndexCommit(input: IndexPushInput): string {
  let sha = '';
  const done = replicatePush(input, () => {
    input.write();
    sha = syncCommit({
      git: input.git,
      workdir: input.workdir,
      message: input.message,
      ...(input.identity === undefined ? {} : { identity: input.identity }),
      ...(input.errorOf === undefined ? {} : { errorOf: input.errorOf }),
      ...(input.errorCode === undefined ? {} : { errorCode: input.errorCode }),
    });
    input.onCommit?.(sha);
    return sha;
  });
  if (!done.ok) {
    const code = done.code ?? 'index-write';
    const reason = done.reason ?? '';
    throw input.describe === undefined
      ? (() => fail(input.errorOf, reason, code))()
      : input.describe({ code, reason, sha: done.sha });
  }
  input.onPushed?.(done.sha);
  return done.sha;
}

export function remoteHeadOf(input: IndexRemoteHeadInput): string {
  const result = syncResult(input.git, ['ls-remote', 'origin', `refs/heads/${input.branch}`], input.workdir);
  if (result.status !== 0) {
    fail(input.errorOf, `无法核对远端分支 ${input.branch}：${tailOf(result.stderr)}`, 'index-write');
  }
  return remoteHeadTextOf(result.stdout);
}

export function verifyIndexPushed(input: IndexVerifyInput): string {
  const headSha = syncRev(input.git, input.workdir, 'HEAD');
  const remoteHead = remoteHeadOf({
    git: input.git,
    workdir: input.workdir,
    branch: input.branch,
    ...(input.errorOf === undefined ? {} : { errorOf: input.errorOf }),
  });
  if (headSha === '' || remoteHead !== headSha) {
    throw input.describe({ headSha, remoteHead });
  }
  return headSha;
}
