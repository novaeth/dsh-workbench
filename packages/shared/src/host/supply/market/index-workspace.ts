import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { IndexSourceSpec } from '../../../contract/protocol/market-index.js';
import { marketBranchOk } from '../../../lib/market-index.js';
import { marketSourceDir } from '../../data/data-root.js';
import { writeTextFile } from '../../runtime/fs/fs-write.js';
import { MARKET_ENTRIES_README_LINES, MARKET_INDEX_README_LINES, marketEntryFilesOfLegacy } from './market-index.js';
import { gitUrlOk, marketIndexDirOf, marketSourceKey, parseMarketIndexJson } from './market-index-parse.js';

export interface IndexGitResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type IndexGit = (args: readonly string[], workdir: string) => IndexGitResult | Promise<IndexGitResult>;

export interface IndexWorkspaceInitInput {
  readonly git: IndexGit;
  readonly root: string;
  readonly source: IndexSourceSpec;
  readonly ref?: string;
  readonly indexPath?: string;
  readonly readme?: boolean;
  readonly stampOnly?: boolean;
  readonly identity?: { readonly name: string; readonly email?: string };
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

export class IndexWorkspaceError extends Error {
  readonly code: string;
  readonly command: string | undefined;

  constructor(message: string, code: string, command?: string) {
    super(message);
    this.name = 'IndexWorkspaceError';
    this.code = code;
    this.command = command;
  }
}

function tailOf(text: string): string {
  return text
    .trim()
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(-4)
    .join(' | ');
}

function sandboxOf(text: string): boolean {
  const lower = text.toLowerCase();
  return lower.includes('operation not permitted') || /\beperm\b/.test(lower);
}

function shortOf(sha: string): string {
  return sha === '' ? '（空）' : sha.slice(0, 7);
}

function isGithub(url: string): boolean {
  const parsed = URL.parse(url);
  if (parsed !== null) return parsed.hostname.toLowerCase() === 'github.com';
  return /^[\w.-]+@github\.com:/i.test(url);
}

function pushedCommandOf(workdir: string, branch: string): string {
  return `git -C ${workdir} push origin HEAD:refs/heads/${branch}`;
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

async function currentBranchOf(git: IndexGit, workdir: string): Promise<string> {
  const result = await run(git, ['rev-parse', '--abbrev-ref', 'HEAD'], workdir);
  const branch = result.status === 0 ? result.stdout.trim() : '';
  if (branch === '' || branch === 'HEAD') {
    throw new IndexWorkspaceError('索引仓库不在一个分支上（detached HEAD）—— 请切回分支后重新初始化', 'index-write');
  }
  return branch;
}

async function assertCleanOf(git: IndexGit, workdir: string): Promise<void> {
  const status = await run(git, ['status', '--porcelain', '--untracked-files=all'], workdir);
  if (status.status !== 0) {
    throw new IndexWorkspaceError(`无法读取索引仓库状态：${tailOf(status.stderr)}`, 'index-write');
  }
  const dirty = status.stdout.trim();
  if (dirty !== '') {
    throw new IndexWorkspaceError(
      `索引仓库的工作区不干净：有未提交改动（${dirty.split('\n').slice(0, 3).join('、')}）—— 请先提交或暂存，再发布`,
      'index-write',
    );
  }
}

async function resolveWorktree(input: IndexWorkspaceInitInput): Promise<{ worktree: string; url: string }> {
  const localPath = (input.source.localPath ?? '').trim();
  if (localPath !== '') {
    const worktree = resolve(localPath);
    if (!existsSync(join(worktree, '.git'))) {
      throw new IndexWorkspaceError(`不是 git 工作区：${worktree}`, 'index-init');
    }
    const origin = await run(input.git, ['remote', 'get-url', 'origin'], worktree);
    const url = origin.status === 0 ? origin.stdout.trim() : '';
    if (origin.status !== 0 || url === '') {
      throw new IndexWorkspaceError(`索引目录没有 origin 远端：${worktree}`, 'index-init');
    }
    return { worktree, url };
  }
  const url = input.source.url.trim();
  if (!gitUrlOk(url)) throw new IndexWorkspaceError(`不是可用的 git 地址：${url}`, 'index-init');
  const base = marketSourceDir(marketSourceKey(input.source), input.root);
  const worktree = join(base, 'worktree');
  if (existsSync(worktree)) return { worktree, url };
  mkdirSync(base, { recursive: true });
  const cloned = await run(input.git, ['clone', url, worktree], input.root);
  if (cloned.status !== 0) {
    const text = `${cloned.stdout}\n${cloned.stderr}`;
    rmSync(worktree, { recursive: true, force: true });
    if (sandboxOf(text)) throw new IndexWorkspaceError(`索引仓库无法克隆：${tailOf(text)}`, 'sandbox');
    throw new IndexWorkspaceError(`索引仓库无法克隆：${tailOf(text)}`, 'index-init', `git clone ${url} ${worktree}`);
  }
  return { worktree, url };
}

async function branchOf(
  input: IndexWorkspaceInitInput,
  worktree: string,
  url: string,
): Promise<{ branch: string; head: boolean }> {
  const asked = (input.ref ?? '').trim();
  if (asked !== '' && !marketBranchOk(asked)) {
    throw new IndexWorkspaceError(`分支名不合格：${asked}`, 'index-init');
  }
  const head = await hasHeadOf(input.git, worktree);
  if (head) {
    const current = await currentBranchOf(input.git, worktree);
    if (asked !== '' && asked !== current) {
      const checked = await run(input.git, ['checkout', asked], worktree);
      if (checked.status !== 0) {
        throw new IndexWorkspaceError(`这个仓库没有分支 ${asked}（当前 ${current}）`, 'index-init');
      }
      return { branch: asked, head };
    }
    return { branch: current, head };
  }
  let branch = asked;
  if (branch === '') {
    const symref = await run(input.git, ['symbolic-ref', '--short', 'HEAD'], worktree);
    const fallback = symref.status === 0 ? symref.stdout.trim() : '';
    if (fallback !== '') branch = fallback;
    else if (isGithub(url)) branch = 'main';
    else {
      throw new IndexWorkspaceError(
        '空仓库需要先确定创建哪个分支：用 --ref <分支> 指定（例如 main / master）。',
        'index-init',
      );
    }
  }
  const created = await run(input.git, ['checkout', '-B', branch], worktree);
  if (created.status !== 0) {
    throw new IndexWorkspaceError(`创建分支 ${branch} 失败：${tailOf(created.stderr)}`, 'index-init');
  }
  return { branch, head };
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

async function commitOf(git: IndexGit, worktree: string, message: string, identity: IndexWorkspaceInitInput['identity'], created: readonly string[]): Promise<string> {
  const added = await run(git, ['add', ...created], worktree);
  if (added.status !== 0) throw new IndexWorkspaceError(`git add 失败：${tailOf(`${added.stdout}\n${added.stderr}`)}`, 'index-init');
  const who: string[] = [];
  if (identity !== undefined) {
    who.push('-c', `user.name=${identity.name}`);
    if (identity.email !== undefined) who.push('-c', `user.email=${identity.email}`);
  }
  const committed = await run(git, [...who, 'commit', '-m', message], worktree);
  const text = `${committed.stdout}\n${committed.stderr}`;
  if (committed.status !== 0 && !/nothing to commit|no changes added|无文件要提交/i.test(text)) {
    throw new IndexWorkspaceError(`git commit 失败：${tailOf(text)}`, 'index-init');
  }
  return await revOf(git, worktree, 'HEAD');
}

async function pushInitCommit(
  input: IndexWorkspaceInitInput,
  worktree: string,
  branch: string,
  base: string,
  planned: PlannedFiles,
): Promise<string> {
  const materialize = materializeOf(worktree, planned);
  let last = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    materialize();
    const sha = await commitOf(input.git, worktree, 'chore: init market index', input.identity, planned.created);
    const pushed = await run(input.git, ['push', 'origin', `HEAD:refs/heads/${branch}`], worktree);
    if (pushed.status === 0) return sha;
    last = tailOf(`${pushed.stdout}\n${pushed.stderr}`);
    const fetched = await run(input.git, ['fetch', 'origin', branch], worktree);
    if (fetched.status !== 0) {
      throw new IndexWorkspaceError(`初始化提交无法推送（分支保护或权限）：${last}`, 'git-auth', pushedCommandOf(worktree, branch));
    }
    const remote = await revOf(input.git, worktree, `origin/${branch}`);
    const ancestor =
      base === '' ||
      (await run(input.git, ['merge-base', '--is-ancestor', base, `origin/${branch}`], worktree)).status === 0;
    if (!ancestor) {
      throw new IndexWorkspaceError(
        `初始化提交无法推送：远端 ${branch} 的历史被改写过（本地基点不在它的祖先里）—— 不会自动合并：${last}`,
        'git-market-rewritten',
        pushedCommandOf(worktree, branch),
      );
    }
    if (remote === '' || remote === base) {
      throw new IndexWorkspaceError(
        `初始化提交无法推送（分支保护或权限）：${last}`,
        'git-market-protected',
        pushedCommandOf(worktree, branch),
      );
    }
    const reset = await run(input.git, ['reset', '--hard', `origin/${branch}`], worktree);
    if (reset.status !== 0) {
      throw new IndexWorkspaceError(`同步远端失败：${tailOf(reset.stderr)}`, 'index-write');
    }
  }
  throw new IndexWorkspaceError(
    `初始化提交无法推送：远端持续变化，重试 3 次仍未成功（${last}）—— 请稍后重新初始化`,
    'index-write',
    pushedCommandOf(worktree, branch),
  );
}

async function remoteHeadOf(git: IndexGit, worktree: string, branch: string): Promise<string> {
  const result = await run(git, ['ls-remote', 'origin', `refs/heads/${branch}`], worktree);
  if (result.status !== 0) {
    throw new IndexWorkspaceError(`无法核对远端分支 ${branch}：${tailOf(result.stderr)}`, 'index-write');
  }
  const line = result.stdout.trim().split('\n')[0] ?? '';
  return line.split(/\s+/)[0] ?? '';
}

export async function initializeIndexWorkspace(input: IndexWorkspaceInitInput): Promise<IndexWorkspaceInitResult> {
  const asked = (input.ref ?? '').trim();
  if (asked !== '' && !marketBranchOk(asked)) {
    throw new IndexWorkspaceError(`分支名不合格：${asked}`, 'index-init');
  }
  const { worktree, url } = await resolveWorktree(input);
  await assertCleanOf(input.git, worktree);
  const { branch, head } = await branchOf(input, worktree, url);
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
    commit = await pushInitCommit(input, worktree, branch, base, planned);
    const headSha = await revOf(input.git, worktree, 'HEAD');
    const remoteHead = await remoteHeadOf(input.git, worktree, branch);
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
