import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { readJsonObject } from '../../runtime/fs/read-json.js';
import { dirname, join, resolve } from 'node:path';
import type { IndexSourceSpec } from '../../../contract/protocol/market-index.js';
import { marketBranchOk } from '../../../lib/market-index.js';
import { writeTextFile } from '../../runtime/fs/fs-write.js';
import { MARKET_ENTRIES_README_LINES, MARKET_INDEX_README_LINES, marketEntryFilesOfLegacy } from './market-index.js';
import { marketIndexDirOf, parseMarketIndexJson } from './market-index-parse.js';
import { IndexWorkspaceError, isGithub, remoteHeadTextOf, sandboxOf, sourceTargetOf, tailOf } from './index-workspace-base.js';
import type { IndexGit, IndexGitResult } from './index-workspace-base.js';
import { replicatePush } from './index-workspace-push.js';

export { IndexWorkspaceError, tailOf } from './index-workspace-base.js';
export type { IndexGit, IndexGitResult } from './index-workspace-base.js';

export type IndexErrorFactory = (message: string, code: string, command?: string) => Error;

export interface IndexWorkspaceInitInput {
  readonly git: IndexGit;
  readonly root: string;
  readonly source: IndexSourceSpec;
  readonly ref?: string;
  readonly indexPath?: string;
  readonly readme?: boolean;
  readonly stampOnly?: boolean;
  readonly identity?: { readonly name: string; readonly email?: string };
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexWorkspaceInitResult {
  readonly worktree: string;
  readonly url: string;
  readonly branch: string;
  readonly commit: string;
  readonly created: readonly string[];
  readonly changed: boolean;
  readonly firstBranch: boolean;
}

export interface IndexWorktreeInput {
  readonly git: IndexGit;
  readonly root: string;
  readonly source: IndexSourceSpec;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexWorkspaceOpenInput {
  readonly git: IndexGit;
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
  readonly git: IndexGit;
  readonly workdir: string;
  readonly branch: string;
  readonly guard?: () => void;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexCommitInput {
  readonly git: IndexGit;
  readonly workdir: string;
  readonly message: string;
  readonly identity?: { readonly name: string; readonly email?: string };
  readonly errorOf?: IndexErrorFactory;
  readonly errorCode?: string;
  readonly paths?: readonly string[];
}

export interface IndexPushInput {
  readonly git: IndexGit;
  readonly workdir: string;
  readonly branch: string;
  readonly baseSha: string;
  readonly write: () => void | Promise<void>;
  readonly message: string;
  readonly identity?: { readonly name: string; readonly email?: string };
  readonly onCommit?: (sha: string) => void;
  readonly onPushed?: (sha: string) => void;
  readonly describe?: (input: { readonly code: string; readonly reason: string; readonly sha: string }) => Error;
  readonly errorOf?: IndexErrorFactory;
  readonly errorCode?: string;
}

export interface IndexVerifyInput {
  readonly git: IndexGit;
  readonly workdir: string;
  readonly branch: string;
  readonly describe: (input: { readonly headSha: string; readonly remoteHead: string }) => Error;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexRemoteHeadInput {
  readonly git: IndexGit;
  readonly workdir: string;
  readonly branch: string;
  readonly errorOf?: IndexErrorFactory;
}

export interface IndexBranchInput {
  readonly git: IndexGit;
  readonly workdir: string;
  readonly errorOf?: IndexErrorFactory;
}

function shortOf(sha: string): string {
  return sha === '' ? '（空）' : sha.slice(0, 7);
}

function pushedCommandOf(workdir: string, branch: string): string {
  return `git -C ${workdir} push origin HEAD:refs/heads/${branch}`;
}

function fail(errorOf: IndexErrorFactory | undefined, message: string, code: string, command?: string): never {
  throw errorOf === undefined ? new IndexWorkspaceError(message, code, command) : errorOf(message, code, command);
}

async function run(git: IndexGit, args: readonly string[], workdir: string): Promise<IndexGitResult> {
  return await git(args, workdir);
}

async function revOf(git: IndexGit, workdir: string, ref: string): Promise<string> {
  const result = await run(git, ['rev-parse', ref], workdir);
  return result.status === 0 ? result.stdout.trim() : '';
}

async function hasHeadOf(git: IndexGit, workdir: string): Promise<boolean> {
  return (await run(git, ['rev-parse', '--verify', 'HEAD'], workdir)).status === 0;
}

async function currentBranchOf(
  git: IndexGit,
  workdir: string,
  errorOf?: IndexErrorFactory,
): Promise<string> {
  const result = await run(git, ['rev-parse', '--abbrev-ref', 'HEAD'], workdir);
  const branch = result.status === 0 ? result.stdout.trim() : '';
  if (branch === '' || branch === 'HEAD') {
    fail(errorOf, '索引仓库不在一个分支上（detached HEAD）—— 请切回分支后重试', 'index-write');
  }
  return branch;
}

async function assertCleanOf(git: IndexGit, workdir: string, errorOf?: IndexErrorFactory): Promise<void> {
  const status = await run(git, ['status', '--porcelain', '--untracked-files=all'], workdir);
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

async function resolveWorktreeOf(input: IndexWorktreeInput): Promise<{ readonly worktree: string; readonly url: string }> {
  const localPath = (input.source.localPath ?? '').trim();
  if (localPath !== '') {
    const worktree = resolve(localPath);
    if (!existsSync(join(worktree, '.git'))) {
      fail(input.errorOf, `不是 git 工作区：${worktree}`, 'index-init');
    }
    const origin = await run(input.git, ['remote', 'get-url', 'origin'], worktree);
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
  const cloned = await run(input.git, ['clone', url, worktree], input.root);
  if (cloned.status !== 0) {
    const text = `${cloned.stdout}\n${cloned.stderr}`;
    rmSync(worktree, { recursive: true, force: true });
    if (sandboxOf(text)) fail(input.errorOf, `索引仓库无法克隆：${tailOf(text)}`, 'sandbox');
    fail(input.errorOf, `索引仓库无法克隆：${tailOf(text)}`, 'index-init', `git clone ${url} ${worktree}`);
  }
  return { worktree, url };
}

async function branchOf(
  git: IndexGit,
  worktree: string,
  url: string,
  asked: string,
  errorOf?: IndexErrorFactory,
): Promise<{ readonly branch: string; readonly head: boolean }> {
  if (asked !== '' && !marketBranchOk(asked)) {
    fail(errorOf, `分支名不合格：${asked}`, 'index-init');
  }
  const head = await hasHeadOf(git, worktree);
  if (head) {
    const current = await currentBranchOf(git, worktree, errorOf);
    if (asked !== '' && asked !== current) {
      const checked = await run(git, ['checkout', asked], worktree);
      if (checked.status !== 0) {
        fail(errorOf, `这个仓库没有分支 ${asked}（当前 ${current}）`, 'index-init');
      }
      return { branch: asked, head };
    }
    return { branch: current, head };
  }
  let branch = asked;
  if (branch === '') {
    const symref = await run(git, ['symbolic-ref', '--short', 'HEAD'], worktree);
    const fallback = symref.status === 0 ? symref.stdout.trim() : '';
    if (fallback !== '') branch = fallback;
    else if (isGithub(url)) branch = 'main';
    else fail(errorOf, '空仓库需要先确定创建哪个分支：用 --ref <分支> 指定（例如 main / master）。', 'index-init');
  }
  const created = await run(git, ['checkout', '-B', branch], worktree);
  if (created.status !== 0) {
    fail(errorOf, `创建分支 ${branch} 失败：${tailOf(created.stderr)}`, 'index-init');
  }
  return { branch, head };
}

async function commitOf(input: IndexCommitInput): Promise<string> {
  const addArgs = input.paths === undefined ? ['add', '-A'] : ['add', ...input.paths];
  const added = await run(input.git, addArgs, input.workdir);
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
  const committed = await run(input.git, [...who, 'commit', '-m', input.message], input.workdir);
  const text = `${committed.stdout}\n${committed.stderr}`;
  if (committed.status !== 0 && !/nothing to commit|no changes added|无文件要提交/i.test(text)) {
    fail(input.errorOf, `git commit 失败：${tailOf(text)}`, input.errorCode ?? 'index-write');
  }
  return await revOf(input.git, input.workdir, 'HEAD');
}

async function remoteHeadValue(
  git: IndexGit,
  workdir: string,
  branch: string,
  errorOf?: IndexErrorFactory,
): Promise<string> {
  const result = await run(git, ['ls-remote', 'origin', `refs/heads/${branch}`], workdir);
  if (result.status !== 0) {
    fail(errorOf, `无法核对远端分支 ${branch}：${tailOf(result.stderr)}`, 'index-write');
  }
  return remoteHeadTextOf(result.stdout);
}

interface PlannedFiles {
  readonly contents: ReadonlyMap<string, string>;
  readonly legacy: boolean;
  readonly created: readonly string[];
}

function planFiles(worktree: string, indexPath: string, readme: boolean): PlannedFiles {
  const contents = new Map<string, string>();
  const written: string[] = [];
  let legacy = false;
  const legacyFile = join(worktree, 'market.json');
  if (indexPath !== 'market.json' && existsSync(legacyFile)) {
    const raw = readFileSync(legacyFile, 'utf8');
    const migrated = marketEntryFilesOfLegacy(raw, indexPath);
    if (migrated === undefined) {
      const parsed = parseMarketIndexJson(raw);
      throw new IndexWorkspaceError(
        `market.json 不合 format 1：${parsed.ok ? '' : parsed.problems.map((one) => one.detail).join('；')}`,
        'index-write',
      );
    }
    for (const file of migrated) {
      const target = join(worktree, ...file.path.split('/'));
      if (existsSync(target)) continue;
      contents.set(file.path, file.text);
      written.push(file.path);
    }
    legacy = true;
    written.push('market.json');
  }
  const marker = join(worktree, indexPath, 'README.md');
  if (!existsSync(marker) && !contents.has(`${indexPath}/README.md`)) {
    contents.set(`${indexPath}/README.md`, MARKET_ENTRIES_README_LINES.join('\n'));
    written.push(`${indexPath}/README.md`);
  }
  const readmeFile = join(worktree, 'README.md');
  if (readme && !existsSync(readmeFile) && !contents.has('README.md')) {
    contents.set('README.md', MARKET_INDEX_README_LINES.join('\n'));
    written.push('README.md');
  }
  return { contents, legacy, created: written };
}

function materializeOf(worktree: string, planned: PlannedFiles): () => void {
  return () => {
    if (planned.legacy) rmSync(join(worktree, 'market.json'), { force: true });
    for (const [path, text] of planned.contents) {
      const target = join(worktree, ...path.split('/'));
      if (existsSync(target)) continue;
      mkdirSync(dirname(target), { recursive: true });
      writeTextFile(target, text);
    }
  };
}

export async function initializeIndexWorkspace(input: IndexWorkspaceInitInput): Promise<IndexWorkspaceInitResult> {
  const asked = (input.ref ?? '').trim();
  if (asked !== '' && !marketBranchOk(asked)) {
    throw new IndexWorkspaceError(`分支名不合格：${asked}`, 'index-init');
  }
  const { worktree, url } = await resolveWorktreeOf(input);
  await assertCleanOf(input.git, worktree, input.errorOf);
  const { branch, head } = await branchOf(input.git, worktree, url, asked, input.errorOf);
  const indexPath = marketIndexDirOf(input.indexPath ?? input.source.path);
  const stampOnly = input.stampOnly === true;
  if (stampOnly && !existsSync(join(worktree, indexPath))) {
    throw new IndexWorkspaceError(
      `仓库里还没有 ${indexPath}/ —— 先选中这个源，按发现页的提示把它初始化成索引`,
      'index-init',
    );
  }
  const planned: PlannedFiles = stampOnly
    ? { contents: new Map(), legacy: false, created: [] }
    : planFiles(worktree, indexPath, input.readme !== false);
  materializeOf(worktree, planned)();
  let commit: string;
  if (planned.created.length > 0) {
    const base = await revOf(input.git, worktree, 'HEAD');
    const materialize = materializeOf(worktree, planned);
    const outcome = await replicatePush({
      git: input.git,
      workdir: worktree,
      branch,
      baseSha: base,
      redo: async () => {
        materialize();
        return await commitOf({
          git: input.git,
          workdir: worktree,
          message: 'chore: init market index',
          identity: input.identity,
          errorOf: input.errorOf,
          errorCode: 'index-init',
          paths: planned.created,
        });
      },
    });
    if (!outcome.ok) {
      const command = outcome.code === 'git-auth' || outcome.code === 'git-market-protected'
        ? pushedCommandOf(worktree, branch)
        : undefined;
      throw new IndexWorkspaceError(
        outcome.code === 'git-auth' ? `初始化提交无法推送（分支保护或权限）：${outcome.reason}` : outcome.reason,
        outcome.code,
        command,
      );
    }
    commit = outcome.sha;
    const headSha = await revOf(input.git, worktree, 'HEAD');
    const remoteHead = await remoteHeadValue(input.git, worktree, branch, input.errorOf);
    if (headSha === '' || remoteHead !== headSha) {
      throw new IndexWorkspaceError(
        `初始化提交未能推送：远端 ${branch} 是 ${shortOf(remoteHead)}，本地是 ${shortOf(headSha)}`,
        'git-market-pushed',
        pushedCommandOf(worktree, branch),
      );
    }
  } else {
    commit = await revOf(input.git, worktree, 'HEAD');
  }
  return {
    worktree,
    url,
    branch,
    commit,
    created: planned.created,
    changed: planned.created.length > 0,
    firstBranch: !head,
  };
}

export async function indexWorktreeOf(input: IndexWorktreeInput): Promise<string> {
  return (await resolveWorktreeOf(input)).worktree;
}

export async function indexCurrentBranch(input: IndexBranchInput): Promise<string> {
  return await currentBranchOf(input.git, input.workdir, input.errorOf);
}

export async function assertIndexClean(input: IndexBranchInput): Promise<void> {
  await assertCleanOf(input.git, input.workdir, input.errorOf);
}

async function prepareResume(
  input: IndexWorkspaceOpenInput,
  worktree: string,
  branch: string,
  paths: readonly string[],
): Promise<void> {
  if (input.source.localPath !== undefined) return;
  const fetched = await run(input.git, ['fetch', 'origin', branch], worktree);
  if (fetched.status !== 0) {
    fail(
      input.errorOf,
      `继续运行前无法拉取索引仓库的远端 ${branch}：${tailOf(`${fetched.stdout}\n${fetched.stderr}`)} —— 本地镜像可能落后，请先恢复网络或凭据后再 resume`,
      'git-auth',
      `git -C ${worktree} fetch origin ${branch}`,
    );
  }
  await run(input.git, ['reset', '--hard', `origin/${branch}`], worktree);
  await run(input.git, ['clean', '-fd', '--', ...paths], worktree);
}

export async function openIndexWorkspace(input: IndexWorkspaceOpenInput): Promise<IndexWorkspaceOpenResult> {
  const { worktree, url } = await resolveWorktreeOf(input);
  const dir = marketIndexDirOf(input.source.path);
  const asked = (input.source.ref ?? input.resume?.branch ?? '').trim();
  const { branch } = await branchOf(input.git, worktree, url, asked, input.errorOf);
  input.onBranch?.(branch);
  if (input.resume !== undefined) await prepareResume(input, worktree, branch, input.resumePaths ?? []);
  else await assertCleanOf(input.git, worktree, input.errorOf);
  return { worktree, dir, branch };
}

export async function syncIndexWorkspace(input: IndexWorkspaceSyncInput): Promise<string> {
  input.guard?.();
  const fetched = await run(input.git, ['fetch', 'origin', input.branch], input.workdir);
  if (fetched.status !== 0) {
    fail(
      input.errorOf,
      `无法拉取索引仓库的远端 ${input.branch}：${tailOf(`${fetched.stdout}\n${fetched.stderr}`)}`,
      'git-auth',
      `git -C ${input.workdir} fetch origin ${input.branch}`,
    );
  }
  const head = await revOf(input.git, input.workdir, 'HEAD');
  const remote = await revOf(input.git, input.workdir, `origin/${input.branch}`);
  if (head !== '' && remote !== '' && head !== remote) {
    const behind = await run(
      input.git,
      ['merge-base', '--is-ancestor', head, `origin/${input.branch}`],
      input.workdir,
    );
    if (behind.status === 0) {
      await run(input.git, ['reset', '--hard', `origin/${input.branch}`], input.workdir);
    }
  }
  return await revOf(input.git, input.workdir, 'HEAD');
}

export function forgetIndexedVersion(workdir: string, dir: string, name: string, version: string): void {
  const file = join(workdir, dir, `${name}.json`);
  if (!existsSync(file)) return;
  const kept = readJsonObject(file);
  if (kept === undefined) return;
  const versions = (Array.isArray(kept['versions']) ? kept['versions'] : []).filter(
    (one: { version?: string } | undefined) => one?.version !== version,
  );
  if (versions.length === 0) rmSync(file, { force: true });
  else writeTextFile(file, `${JSON.stringify({ ...kept, versions }, null, 2)}\n`);
}

export async function pushIndexCommit(input: IndexPushInput): Promise<string> {
  let sha = '';
  const outcome = await replicatePush({
    git: input.git,
    workdir: input.workdir,
    branch: input.branch,
    baseSha: input.baseSha,
    redo: async () => {
      await input.write();
      sha = await commitOf({
        git: input.git,
        workdir: input.workdir,
        message: input.message,
        ...(input.identity === undefined ? {} : { identity: input.identity }),
        ...(input.errorOf === undefined ? {} : { errorOf: input.errorOf }),
        ...(input.errorCode === undefined ? {} : { errorCode: input.errorCode }),
      });
      input.onCommit?.(sha);
      return sha;
    },
  });
  if (!outcome.ok) {
    const code = outcome.code;
    const reason = outcome.reason;
    throw input.describe === undefined
      ? fail(input.errorOf, reason, code)
      : input.describe({ code, reason, sha: outcome.sha });
  }
  input.onPushed?.(outcome.sha);
  return outcome.sha;
}

export async function remoteHeadOf(input: IndexRemoteHeadInput): Promise<string> {
  return await remoteHeadValue(input.git, input.workdir, input.branch, input.errorOf);
}

export async function verifyIndexPushed(input: IndexVerifyInput): Promise<string> {
  const headSha = await revOf(input.git, input.workdir, 'HEAD');
  const remoteHead = await remoteHeadValue(input.git, input.workdir, input.branch, input.errorOf);
  if (headSha === '' || remoteHead !== headSha) {
    throw input.describe({ headSha, remoteHead });
  }
  return headSha;
}
