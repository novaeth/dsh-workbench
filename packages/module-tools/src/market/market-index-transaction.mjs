import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';
import { marketIndexDirOf, marketSourceKey } from '@dsh-workbench/shared/host-internal/supply';

export class MarketIndexError extends Error {
  constructor(message, step, command) {
    super(message);
    this.name = 'MarketIndexError';
    this.step = step;
    this.command = command;
  }
}

export function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

export function tailOf(text) {
  return String(text ?? '')
    .trim()
    .split('\n')
    .filter((one) => one.trim() !== '')
    .slice(-4)
    .join(' | ');
}

export function shortOf(value) {
  return typeof value === 'string' && value.length >= 7 ? value.slice(0, 7) : String(value ?? '');
}

export function runGit(exec, cwd, argv, { allowFailure = false } = {}) {
  return exec('git', ['-C', cwd, ...argv], { capture: true, allowFailure });
}

export function revOf(exec, workdir, ref) {
  const result = runGit(exec, workdir, ['rev-parse', ref], { allowFailure: true });
  return result.status === 0 ? result.stdout.trim() : '';
}

export function currentBranch(exec, cwd) {
  const result = runGit(exec, cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = result.status === 0 ? result.stdout.trim() : '';
  if (branch === '' || branch === 'HEAD') {
    throw new MarketIndexError('索引仓库不在一个分支上（detached HEAD）—— 请切回分支后重新发布', 'index-write');
  }
  return branch;
}

export function worktreeOf(plan, exec, home) {
  const source = plan.source;
  if (source.localPath !== undefined) return source.localPath;
  const base = join(workbenchRootOf(home), 'market-index', marketSourceKey(source));
  const workdir = join(base, 'worktree');
  if (existsSync(workdir)) return workdir;
  mkdirSync(base, { recursive: true });
  const branch = source.ref === undefined ? [] : ['--branch', source.ref];
  const cloned = exec('git', ['clone', ...branch, source.url, workdir], { capture: true, allowFailure: true });
  if (cloned.status !== 0) {
    rmSync(workdir, { recursive: true, force: true });
    throw new MarketIndexError(
      `索引仓库无法克隆：${tailOf(`${cloned.stdout}\n${cloned.stderr}`)}`,
      'index-write',
      `git clone ${source.url} ${workdir}`,
    );
  }
  return workdir;
}

export function assertClean(exec, workdir) {
  const status = runGit(exec, workdir, ['status', '--porcelain', '--untracked-files=all']);
  if (status.status !== 0) throw new MarketIndexError(`无法读取索引仓库状态：${tailOf(status.stderr)}`, 'index-write');
  const dirty = status.stdout.trim();
  if (dirty !== '') {
    throw new MarketIndexError(
      `索引仓库的工作区不干净（${dirty.split('\n').slice(0, 3).join('、')}）—— 请先提交或暂存，再发布`,
      'index-write',
    );
  }
}

function commitOf(exec, workdir, message, identity) {
  const added = runGit(exec, workdir, ['add', '-A'], { allowFailure: true });
  if (added.status !== 0) throw new MarketIndexError(`git add 失败：${tailOf(`${added.stdout}\n${added.stderr}`)}`);
  const who = [];
  if (identity !== undefined) {
    who.push('-c', `user.name=${identity.name}`);
    if (identity.email !== undefined) who.push('-c', `user.email=${identity.email}`);
  }
  const committed = runGit(exec, workdir, [...who, 'commit', '-m', message], { allowFailure: true });
  const text = `${committed.stdout}\n${committed.stderr}`;
  if (committed.status !== 0 && !/nothing to commit|no changes added|无文件要提交/i.test(text)) {
    throw new MarketIndexError(`git commit 失败：${tailOf(text)}`);
  }
  const head = runGit(exec, workdir, ['rev-parse', 'HEAD']);
  return head.status === 0 ? head.stdout.trim() : '';
}

function pushOf(exec, workdir, branch, remote = 'origin') {
  return runGit(exec, workdir, ['push', remote, `HEAD:refs/heads/${branch}`], { allowFailure: true });
}

export function remoteHeadOf(exec, workdir, branch) {
  const result = runGit(exec, workdir, ['ls-remote', 'origin', `refs/heads/${branch}`], { allowFailure: true });
  if (result.status !== 0) {
    throw new MarketIndexError(`无法核对远端分支 ${branch}：${tailOf(result.stderr)}`, 'index-write');
  }
  const line = result.stdout.trim().split('\n')[0] ?? '';
  return line.split(/\s+/)[0] ?? '';
}

function syncWorktree(exec, workdir, branch) {
  const fetched = runGit(exec, workdir, ['fetch', 'origin', branch], { allowFailure: true });
  if (fetched.status !== 0) {
    throw new MarketIndexError(
      `无法拉取索引仓库的远端 ${branch}：${tailOf(`${fetched.stdout}\n${fetched.stderr}`)}`,
      'git-auth',
      `git -C ${workdir} fetch origin ${branch}`,
    );
  }
  const head = revOf(exec, workdir, 'HEAD');
  const remote = revOf(exec, workdir, `origin/${branch}`);
  if (head === '' || remote === '' || head === remote) return;
  const behind = runGit(exec, workdir, ['merge-base', '--is-ancestor', head, `origin/${branch}`], {
    allowFailure: true,
  });
  if (behind.status !== 0) return;
  runGit(exec, workdir, ['reset', '--hard', `origin/${branch}`], { allowFailure: true });
}

function replicatePush(exec, workdir, branch, base, redo) {
  let last = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const sha = redo();
    const pushed = pushOf(exec, workdir, branch);
    if (pushed.status === 0) return { ok: true, sha };
    last = tailOf(`${pushed.stdout}\n${pushed.stderr}`);
    const fetched = runGit(exec, workdir, ['fetch', 'origin', branch], { allowFailure: true });
    if (fetched.status !== 0) return { ok: false, code: 'git-auth', reason: last };
    const remote = revOf(exec, workdir, `origin/${branch}`);
    const ancestor =
      base === ''
        ? true
        : runGit(exec, workdir, ['merge-base', '--is-ancestor', base, `origin/${branch}`], {
            allowFailure: true,
          }).status === 0;
    if (!ancestor) {
      return {
        ok: false,
        code: 'git-market-rewritten',
        reason: `远端 ${branch} 的历史被改写过（本地基点不在它的祖先里）—— 不会自动合并：${last}`,
      };
    }
    if (remote === '' || remote === base) {
      return { ok: false, code: 'git-market-protected', reason: last };
    }
    const reset = runGit(exec, workdir, ['reset', '--hard', `origin/${branch}`], { allowFailure: true });
    if (reset.status !== 0) {
      return { ok: false, code: 'index-write', reason: `同步远端失败：${tailOf(reset.stderr)}` };
    }
  }
  return { ok: false, code: 'index-write', reason: `远端持续变化，重试 3 次仍未成功（${last}）—— 请稍后重新发布` };
}

function prepareResume({ plan, exec, workdir, branch, paths }) {
  if (plan.source.localPath !== undefined) return;
  const fetched = runGit(exec, workdir, ['fetch', 'origin', branch], { allowFailure: true });
  if (fetched.status !== 0) {
    throw new MarketIndexError(
      `继续运行前无法拉取索引仓库的远端 ${branch}：${tailOf(`${fetched.stdout}\n${fetched.stderr}`)} —— 本地镜像可能落后，请先恢复网络或凭据后再 resume`,
      'git-auth',
      `git -C ${workdir} fetch origin ${branch}`,
    );
  }
  runGit(exec, workdir, ['reset', '--hard', `origin/${branch}`], { allowFailure: true });
  runGit(exec, workdir, ['clean', '-fd', '--', ...paths], { allowFailure: true });
}

export function openIndexWorkspace({ plan, exec, home, resume, resumePaths = [], onBranch }) {
  const workdir = worktreeOf(plan, exec, home);
  const dir = marketIndexDirOf(plan.source.path);
  const branch = plan.source.ref ?? resume?.branch ?? currentBranch(exec, workdir);
  onBranch?.(branch);
  if (resume !== undefined) prepareResume({ plan, exec, workdir, branch, paths: resumePaths });
  else assertClean(exec, workdir);
  return { workdir, dir, branch };
}

export function syncIndexWorkspace({ exec, workdir, branch, guard }) {
  guard?.();
  syncWorktree(exec, workdir, branch);
  return revOf(exec, workdir, 'HEAD');
}

export function forgetIndexedVersion(workdir, dir, name, version) {
  const file = join(workdir, dir, `${name}.json`);
  if (!existsSync(file)) return;
  const kept = JSON.parse(readFileSync(file, 'utf8'));
  const versions = (Array.isArray(kept.versions) ? kept.versions : []).filter((one) => one?.version !== version);
  if (versions.length === 0) rmSync(file, { force: true });
  else writeFileSync(file, `${JSON.stringify({ ...kept, versions }, null, 2)}\n`);
}

export function pushIndexCommit({ exec, workdir, branch, baseSha, write, message, identity, onCommit, onPushed, describe }) {
  let sha = '';
  const done = replicatePush(exec, workdir, branch, baseSha, () => {
    write();
    sha = commitOf(exec, workdir, message, identity);
    onCommit?.(sha);
    return sha;
  });
  if (!done.ok) {
    throw describe === undefined
      ? new MarketIndexError(done.reason, done.code)
      : describe({ code: done.code, reason: done.reason, sha });
  }
  onPushed?.(done.sha);
  return done.sha;
}

export function verifyIndexPushed({ exec, workdir, branch, describe }) {
  const headSha = revOf(exec, workdir, 'HEAD');
  const remoteHead = remoteHeadOf(exec, workdir, branch);
  if (headSha === '' || remoteHead !== headSha) {
    throw describe({ headSha, remoteHead });
  }
  return headSha;
}

export function failureEnvelopeOf(error, base, phase) {
  return {
    ...base,
    updated: false,
    phase,
    code: error instanceof MarketIndexError ? error.step : undefined,
    reason: messageOf(error),
  };
}
