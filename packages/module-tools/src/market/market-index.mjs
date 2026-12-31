import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { MARKET_INDEX_DIR, MARKET_INDEX_PATH } from '@dsh-workbench/shared/contract/protocol/market-index';

import { isPackageName, workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';
import {
  MARKET_ENTRIES_README_LINES,
  MARKET_INDEX_README_LINES,
  authorTextOf,
  claimOf,
  gitUrlOk,
  marketArtifactPath,
  marketArtifactRoot,
  marketEntryFileOf,
  marketEntryFilesOfLegacy,
  marketIndexDirOf,
  parseMarketIndexJson,
  parseMarketSources,
  readPublishedMarket,
} from '@dsh-workbench/shared/host-internal/supply';

import {
  INDEX_UNCONFIGURED_MESSAGE,
  MarketIndexError,
  artifactPushErrorOf,
  claimProblemText,
  failureEnvelopeOf,
  identityOf,
  indexPlanFromArgument,
  indexPlanFromSources,
  indexPushErrorOf,
  initPushErrorOf,
  messageOf,
  missingPublisherText,
  publishSourceOf,
  pushVerifyErrorOf,
  refreshMetaOf,
  sanitizeManifest,
  unitOf,
  upsertIndexEntry,
  versionRecordOf,
  withEntryMeta,
} from './market-index-rules.mjs';

import { localPackOf, modulePackProblems, normalizePackPath, safePackPath } from '../support/pack-files.mjs';
import { parseOptions } from '../support/options.mjs';
import {
  assertClean,
  currentBranch,
  forgetIndexedVersion,
  openIndexWorkspace,
  pushIndexCommit,
  remoteHeadOf,
  revOf,
  runGit,
  syncIndexWorkspace,
  tailOf,
  verifyIndexPushed,
  worktreeOf,
} from './market-index-transaction.mjs';

export { MarketIndexError };
export {
  claimProblemText,
  identityOf,
  indexEntryOf,
  mergeEntryCategory,
  mergeEntryLabels,
  missingPublisherText,
  sanitizeManifest,
  versionRecordOf,
} from './market-index-rules.mjs';

const MARKET_DIR = MARKET_INDEX_DIR;
const LEGACY_FILE = MARKET_INDEX_PATH;
const INDEX_OPTIONS = {
  values: ['--index', '--index-source', '--index-ref', '--index-path', '--index-policy'],
};

function readWorktreeIndex(workdir, sourcePath) {
  const published = readPublishedMarket({ worktree: workdir, sourcePath });
  if (published.index !== undefined) return published.index;
  if (published.problems.length === 0) return { format: 1, plugins: [] };
  const detail = published.problems.map((one) => one.detail).join('；');
  if (existsSync(join(workdir, published.indexPath))) {
    throw new MarketIndexError(`${published.indexPath}/ 里有不合规的条目：${detail}`, 'index-write');
  }
  throw new MarketIndexError(`${LEGACY_FILE} 不合 format 1：${detail}`, 'index-write');
}

function assertClaimFree(claim, name, unit) {
  if (claim.state === 'conflict' || claim.state === 'unit-taken' || claim.state === 'path-taken') {
    throw new MarketIndexError(claimProblemText(name, claim, unit), 'market-owner');
  }
}

function ensureClaimFree(workdir, dir, input) {
  assertClaimFree(claimOf(readWorktreeIndex(workdir, dir), input), input.name, input.unit);
}

function ensureVersionFree(workdir, dir, input) {
  const entry = readWorktreeIndex(workdir, dir).plugins.find((one) => one.name === input.name);
  if (entry?.versions.some((one) => one.version === input.version) === true) {
    throw new MarketIndexError(`索引里已经有 ${input.name}@${input.version} —— 请更换版本号后重新发布`, 'market-owner');
  }
}

function writeEntryFile(workdir, dir, entry) {
  const file = marketEntryFileOf(entry, dir);
  const target = join(workdir, ...file.path.split('/'));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, file.text);
  return file.path;
}

function migrateLegacyIndex(workdir, dir) {
  const legacy = join(workdir, LEGACY_FILE);
  if (!existsSync(legacy)) return [];
  const files = marketEntryFilesOfLegacy(readFileSync(legacy, 'utf8'), dir);
  if (files === undefined) {
    const parsed = parseMarketIndexJson(readFileSync(legacy, 'utf8'));
    throw new MarketIndexError(
      `${LEGACY_FILE} 不合 format 1：${parsed.ok ? '' : parsed.problems.map((one) => one.detail).join('；')}`,
      'index-write',
    );
  }
  const written = [];
  for (const file of files) {
    const target = join(workdir, ...file.path.split('/'));
    if (existsSync(target)) continue;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.text);
    written.push(file.path);
  }
  const marker = join(workdir, dir, 'README.md');
  if (!existsSync(marker)) {
    mkdirSync(join(workdir, dir), { recursive: true });
    writeFileSync(marker, MARKET_ENTRIES_README_LINES.join('\n'));
    written.push(`${dir}/README.md`);
  }
  rmSync(legacy);
  written.push(LEGACY_FILE);
  return written;
}

function readSources(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parseMarketSources(parsed).payload;
  } catch {
    return { sources: [], selected: null };
  }
}

export function resolveIndexPlan({ args = [], options, home, exec }) {
  const parsed = options ?? parseOptions(args, INDEX_OPTIONS);
  const asked = (parsed.value('--index') ?? 'auto').trim();
  if (asked === 'none') return undefined;
  const cli = {
    indexRef: parsed.value('--index-ref'),
    indexPath: parsed.value('--index-path'),
    indexPolicy: parsed.value('--index-policy'),
    indexSource: parsed.value('--index-source'),
  };
  let result;
  if (asked !== 'auto' && asked !== '') {
    const resolvedPath = resolve(asked);
    const isDirectory = existsSync(resolvedPath);
    let remoteUrl = '';
    if (isDirectory) {
      const remote = exec('git', ['-C', resolvedPath, 'remote', 'get-url', 'origin'], {
        capture: true,
        allowFailure: true,
      });
      remoteUrl = remote.status === 0 ? remote.stdout.trim() : '';
    }
    result = indexPlanFromArgument({ asked, resolvedPath, isDirectory, remoteUrl, cli });
  } else {
    const payload = readSources(join(workbenchRootOf(home), 'market-index', 'sources.json'));
    result = indexPlanFromSources(payload, cli);
  }
  if (!result.ok) throw new MarketIndexError(result.message, result.code);
  const plan = result.plan;
  if (plan === undefined) {
    if (asked === 'auto' || asked === '') return undefined;
    throw new MarketIndexError(INDEX_UNCONFIGURED_MESSAGE, 'index-write');
  }
  if (plan.source.url === '' && plan.source.localPath !== undefined) {
    const remote = exec('git', ['-C', plan.source.localPath, 'remote', 'get-url', 'origin'], {
      capture: true,
      allowFailure: true,
    });
    const url = remote.status === 0 ? remote.stdout.trim() : '';
    if (url === '') {
      throw new MarketIndexError(`索引目录没有 origin 远端：${plan.source.localPath}`, 'index-write');
    }
    plan.source.url = url;
  }
  return plan;
}

function artifactFilesOf(exec, root, manifest, provided) {
  let files;
  if (Array.isArray(provided)) {
    files = provided.map((one) => normalizePackPath(one));
  } else {
    files = localPackOf(exec, root, (message) => new MarketIndexError(message, 'artifacts')).files;
  }
  const problems = modulePackProblems(manifest, files);
  if (problems.length > 0) throw new MarketIndexError(problems.join('；'), 'artifacts');
  return files;
}

function artifactSourcesOf(root, files) {
  const rootReal = realpathSync(root);
  const sources = [];
  for (const one of files) {
    const rel = normalizePackPath(one);
    if (rel === 'package.json') continue;
    const safe = safePackPath(rel);
    if (safe === undefined) {
      throw new MarketIndexError(`npm pack 清单包含不安全的路径：${rel}`, 'artifacts');
    }
    const src = join(root, safe);
    if (!existsSync(src)) {
      throw new MarketIndexError(`npm pack 列出的文件不在包目录中：${safe}`, 'artifacts');
    }
    const stat = statSync(src);
    const real = realpathSync(src);
    const inside = relative(rootReal, real);
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
      throw new MarketIndexError(`产物文件链接越出包根：${safe}`, 'artifacts');
    }
    sources.push({ rel: safe, src: real, mode: stat.mode & 0o777 });
  }
  return sources;
}

function copyArtifacts(workdir, name, manifest, sources) {
  if (!isPackageName(name)) {
    throw new MarketIndexError(`包名不是合法的 npm 名称，无法作为产物路径：${JSON.stringify(name)}`, 'index-write');
  }
  const path = marketArtifactRoot(name);
  const dest = join(workdir, path);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const one of sources) {
    const target = join(dest, one.rel);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(one.src, target);
    chmodSync(target, one.mode);
  }
  writeFileSync(join(dest, 'package.json'), `${JSON.stringify(sanitizeManifest(manifest), null, 2)}\n`);
  return path;
}

export function marketClaim({ plan, exec, home, name, unit, publisher }) {
  const workdir = worktreeOf(plan, exec, home);
  return claimOf(readWorktreeIndex(workdir, plan.source.path), {
    name,
    publisher,
    unit,
    artifactPath: marketArtifactRoot(name),
  });
}

function stepReporter(onStep, setPhase) {
  return (step) => {
    if (typeof step.phase === 'string') setPhase(step.phase);
    try {
      onStep?.(step);
    } catch {
      return;
    }
  };
}

function pushEntry({ exec, workdir, branch, baseSha, write, manifest, action, message, report, setPhase, failureOf }) {
  const key = action === 'artifacts' ? 'artifactCommit' : 'indexCommit';
  const flag = action === 'artifacts' ? 'artifactPushed' : 'indexPushed';
  return pushIndexCommit({
    exec,
    workdir,
    branch,
    baseSha,
    write,
    message,
    identity: identityOf(manifest),
    onCommit: (sha) => report({ phase: `${action}-committed`, [key]: sha }),
    onPushed: (sha) => report({ phase: `${action}-pushed`, [key]: sha, [flag]: true }),
    describe: (input) => {
      setPhase(action);
      return failureOf(input);
    },
  });
}

export function updateMarketIndex(options) {
  const { plan, exec, home, root, manifest, version, publish, now, resume, onStep } = options;
  const unit = options.unit ?? unitOf(manifest);
  const publisher = options.publisher ?? authorTextOf(manifest);
  const entryName = `${manifest.name}@${version}`;
  const claimPath = marketArtifactRoot(manifest.name);
  let base = { kind: 'git', url: plan.source.url, entry: entryName };
  let phase = 'start';
  const report = stepReporter(onStep, (next) => {
    phase = next;
  });
  try {
    const { workdir, dir, branch } = openIndexWorkspace({
      plan,
      exec,
      home,
      resume,
      resumePaths: [claimPath, marketIndexDirOf(plan.source.path)],
      onBranch: (next) => {
        base = { ...base, branch: next };
      },
    });
    if (resume !== undefined) forgetIndexedVersion(workdir, dir, manifest.name, version);
    if (typeof resume?.indexCommit === 'string' && resume.indexCommit !== '' && resume.indexPushed === true) {
      const remote = remoteHeadOf(exec, workdir, branch);
      if (remote === resume.indexCommit) {
        report({ phase: 'remote-checked', indexCommit: resume.indexCommit, indexPushed: true });
        return {
          ...base,
          ...(typeof resume.path === 'string' ? { path: resume.path } : {}),
          commit: typeof resume.artifactCommit === 'string' ? resume.artifactCommit : resume.indexCommit,
          updated: true,
          resumed: true,
        };
      }
    }
    const baseSha = syncIndexWorkspace({
      exec,
      workdir,
      branch,
      guard: () => {
        if (publisher === '') throw new MarketIndexError(missingPublisherText(), 'market-owner');
      },
    });
    const claimInput = { name: manifest.name, publisher, unit, version, artifactPath: claimPath };
    ensureClaimFree(workdir, dir, claimInput);
    ensureVersionFree(workdir, dir, claimInput);
    let source;
    let artifactPath;
    if (plan.policy === 'artifacts-in-repo') {
      const artifactFiles = artifactFilesOf(exec, root, manifest, options.files);
      const sources = artifactSourcesOf(root, artifactFiles);
      report({ phase: 'artifacts' });
      const artifactSha = pushEntry({
        exec,
        workdir,
        branch,
        baseSha,
        manifest,
        report,
        write: () => {
          ensureClaimFree(workdir, dir, claimInput);
          migrateLegacyIndex(workdir, dir);
          artifactPath = copyArtifacts(workdir, manifest.name, manifest, sources);
          report({ phase: 'artifacts-copied' });
        },
        message: `chore(release): ${entryName}`,
        action: 'artifacts',
        setPhase: (next) => {
          phase = next;
        },
        failureOf: ({ code, reason, sha }) =>
          artifactPushErrorOf({ workdir, branch, code, reason, sha }),
      });
      source = { type: 'git', url: plan.source.url, commit: artifactSha, path: artifactPath };
    } else {
      source = publishSourceOf(publish ?? {});
      if (source === undefined) throw new MarketIndexError('该出口没有可写入索引的 source（tarball 不进入索引）', 'index-write');
      if (source.type === 'npm' && source.registry === 'https://registry.npmjs.org/') delete source.registry;
    }
    const versionRecord = versionRecordOf({ manifest, version, source, at: now() });
    report({ phase: 'index' });
    const indexSha = pushEntry({
      exec,
      workdir,
      branch,
      baseSha,
      manifest,
      report,
      write: () => {
        if (plan.policy !== 'artifacts-in-repo') migrateLegacyIndex(workdir, dir);
        ensureClaimFree(workdir, dir, claimInput);
        ensureVersionFree(workdir, dir, claimInput);
        const current = readWorktreeIndex(workdir, dir).plugins.find((one) => one.name === manifest.name);
        const next = upsertIndexEntry({
          current,
          manifest,
          versionRecord,
          metadata: options.metadata === true,
          labels: options.labels,
          category: options.category,
        });
        writeEntryFile(workdir, dir, next);
      },
      message: `chore(market): ${entryName}`,
      action: 'index',
      setPhase: (next) => {
        phase = next;
      },
      failureOf: ({ code, reason, sha }) => indexPushErrorOf({ code, reason, sha }),
    });
    verifyIndexPushed({
      exec,
      workdir,
      branch,
      describe: ({ headSha, remoteHead }) => {
        phase = 'remote-check';
        return pushVerifyErrorOf({ action: 'update', policy: plan.policy, branch, remoteHead, headSha });
      },
    });
    report({ phase: 'remote-checked' });
    return {
      ...base,
      ...(artifactPath === undefined ? {} : { path: artifactPath }),
      commit: source.type === 'git' ? source.commit : indexSha,
      updated: true,
      phase: 'done',
    };
  } catch (error) {
    return failureEnvelopeOf(error, base, phase);
  }
}

export function refreshMarketEntry(options) {
  const { plan, exec, home, manifest } = options;
  const publisher = options.publisher ?? authorTextOf(manifest);
  const unit = options.unit ?? unitOf(manifest);
  let base = { kind: 'git', url: plan.source.url, entry: manifest.name };
  let phase = 'start';
  try {
    const { workdir, dir, branch } = openIndexWorkspace({
      plan,
      exec,
      home,
      onBranch: (next) => {
        base = { ...base, branch: next };
      },
    });
    const baseSha = syncIndexWorkspace({
      exec,
      workdir,
      branch,
      guard: () => {
        if (publisher === '') throw new MarketIndexError(missingPublisherText(), 'market-owner');
      },
    });
    const index = readWorktreeIndex(workdir, dir);
    const existing = index.plugins.find((one) => one.name === manifest.name);
    if (existing === undefined) {
      throw new MarketIndexError(`${manifest.name} 尚未在索引中 —— 请先正常发布一个版本`, 'index-write');
    }
    assertClaimFree(
      claimOf(index, {
        name: manifest.name,
        publisher,
        unit,
        artifactPath: marketArtifactRoot(manifest.name),
      }),
      manifest.name,
      unit,
    );
    const latest = existing.versions[0]?.version ?? '';
    const meta = refreshMetaOf({ existing, manifest, labels: options.labels, category: options.category });
    if (isDeepStrictEqual(withEntryMeta(existing, meta), existing)) {
      return { ...base, updated: false, unchanged: true, version: latest, phase: 'done' };
    }
    const commit = pushIndexCommit({
      exec,
      workdir,
      branch,
      baseSha,
      write: () => {
        const fresh = readWorktreeIndex(workdir, dir).plugins.find((one) => one.name === manifest.name);
        if (fresh === undefined) {
          throw new MarketIndexError(`${manifest.name} 尚未在索引中 —— 请先正常发布一个版本`, 'index-write');
        }
        writeEntryFile(workdir, dir, withEntryMeta(fresh, meta));
      },
      message: `chore(market): refresh ${manifest.name}`,
      identity: identityOf(manifest),
    });
    verifyIndexPushed({
      exec,
      workdir,
      branch,
      describe: ({ headSha, remoteHead }) => {
        phase = 'remote-check';
        return pushVerifyErrorOf({ action: 'refresh', branch, remoteHead, headSha });
      },
    });
    return { ...base, updated: true, version: latest, commit, phase: 'done' };
  } catch (error) {
    return failureEnvelopeOf(error, base, phase);
  }
}

function hasHead(exec, workdir) {
  return runGit(exec, workdir, ['rev-parse', '--verify', 'HEAD'], { allowFailure: true }).status === 0;
}

function isGithub(url) {
  try {
    return new URL(url).hostname.toLowerCase() === 'github.com';
  } catch {
    return /^[\w.-]+@github\.com:/i.test(url);
  }
}

function defaultBranchOf(exec, workdir, url, ref) {
  const asked = String(ref ?? '').trim();
  if (asked !== '') return asked;
  const symref = runGit(exec, workdir, ['symbolic-ref', '--short', 'HEAD'], { allowFailure: true });
  const branch = symref.status === 0 ? symref.stdout.trim() : '';
  if (branch !== '') return branch;
  if (isGithub(url)) return 'main';
  throw new MarketIndexError(
    '空仓库需要先确定创建哪个分支：用 --ref <分支> 指定（例如 main / master）。',
    'index-init',
  );
}

export function initializeMarketRepo(options) {
  const { exec, home, url, dir, ref, indexPath = MARKET_DIR, readme = true } = options;
  let workdir;
  let remote = String(url ?? '').trim();
  if (dir !== undefined) {
    workdir = resolve(dir);
    if (!existsSync(join(workdir, '.git'))) {
      throw new MarketIndexError(`不是 git 工作区：${workdir}`, 'index-init');
    }
    const origin = runGit(exec, workdir, ['remote', 'get-url', 'origin'], { allowFailure: true });
    if (origin.status !== 0 || origin.stdout.trim() === '') {
      throw new MarketIndexError(`索引目录没有 origin 远端：${workdir}`, 'index-init');
    }
    remote = origin.stdout.trim();
  } else {
    if (!gitUrlOk(remote)) throw new MarketIndexError(`不是可用的 git 地址：${remote}`, 'index-init');
    workdir = worktreeOf({ source: { kind: 'git', url: remote } }, exec, home);
  }
  assertClean(exec, workdir);
  const head = hasHead(exec, workdir);
  const branch = head ? currentBranch(exec, workdir) : defaultBranchOf(exec, workdir, remote, ref);
  if (!head) {
    const switched = runGit(exec, workdir, ['checkout', '-B', branch], { allowFailure: true });
    if (switched.status !== 0) throw new MarketIndexError(`创建分支 ${branch} 失败：${tailOf(switched.stderr)}`, 'index-init');
  }
  const created = migrateLegacyIndex(workdir, indexPath);
  const indexDir = join(workdir, indexPath);
  const marker = join(indexDir, 'README.md');
  if (!existsSync(marker)) {
    mkdirSync(indexDir, { recursive: true });
    writeFileSync(marker, MARKET_ENTRIES_README_LINES.join('\n'));
    created.push(`${indexPath}/README.md`);
  }
  const readmeFile = join(workdir, 'README.md');
  if (readme && !existsSync(readmeFile)) {
    writeFileSync(readmeFile, `${MARKET_INDEX_README_LINES.join('\n')}`);
    created.push('README.md');
  }
  let commit;
  if (created.length > 0) {
    const baseSha = revOf(exec, workdir, 'HEAD');
    commit = pushIndexCommit({
      exec,
      workdir,
      branch,
      baseSha,
      write: () => {
        const added = runGit(exec, workdir, ['add', ...created], { allowFailure: true });
        if (added.status !== 0) throw new MarketIndexError(`git add 失败：${tailOf(added.stderr)}`, 'index-init');
      },
      message: 'chore: init market index',
      describe: ({ code, reason }) => initPushErrorOf({ workdir, branch, code, reason }),
    });
    verifyIndexPushed({
      exec,
      workdir,
      branch,
      describe: ({ headSha, remoteHead }) =>
        pushVerifyErrorOf({ action: 'init', branch, remoteHead, headSha }),
    });
  } else {
    commit = revOf(exec, workdir, 'HEAD');
  }
  return { ok: true, url: remote, branch, commit, created, changed: created.length > 0, firstBranch: !head };
}

export function marketPublishedVersions({ plan, exec, home, name, warn = () => {} }) {
  try {
    const workdir = worktreeOf(plan, exec, home);
    const entry = readWorktreeIndex(workdir, plan.source.path).plugins.find((one) => one.name === name);
    return entry?.versions.map((one) => one.version) ?? [];
  } catch (error) {
    warn(messageOf(error));
    return [];
  }
}

export function verifyMarketArtifact({ plan, exec, home, name, path, commit }) {
  const workdir = worktreeOf(plan, exec, home);
  const found = runGit(exec, workdir, ['cat-file', '-e', `${commit}^{commit}`], { allowFailure: true });
  if (found.status !== 0) {
    throw new MarketIndexError(`索引仓库里找不到 commit ${commit}`, 'market-verify');
  }
  const tree = runGit(exec, workdir, ['ls-tree', '-r', '--name-only', commit], { allowFailure: true });
  if (tree.status !== 0) {
    throw new MarketIndexError(`无法读取 commit ${commit} 的内容：${tailOf(tree.stderr)}`, 'market-verify');
  }
  const artifactPath = typeof path === 'string' && path !== '' ? path : marketArtifactPath(name);
  const prefix = `${artifactPath}/`;
  const files = tree.stdout
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one.startsWith(prefix))
    .map((one) => one.slice(prefix.length));
  return { path: artifactPath, files };
}
