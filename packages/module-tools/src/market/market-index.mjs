import { readJsonValue } from '@dsh-workbench/shared/host-internal/runtime';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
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

import { isPackageName, marketIndexBase, workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';
import {
  MARKET_ENTRIES_README_LINES,
  authorTextOf,
  claimOf,
  marketArtifactPath,
  marketArtifactRoot,
  marketEntryFileOf,
  marketEntryFilesOfLegacy,
  marketIndexDirOf,
  parseMarketIndexJson,
  initializeIndexWorkspace,
  IndexWorkspaceError,
  parseMarketSources,
  readPublishedMarket,
} from '@dsh-workbench/shared/host-internal/supply';

import {
  INDEX_UNCONFIGURED_MESSAGE,
  MarketIndexError,
  artifactPushErrorOf,
  claimBlockOf,
  failureEnvelopeOf,
  identityOf,
  indexPlanFromArgument,
  indexPlanFromSources,
  indexPushErrorOf,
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
  forgetIndexedVersion,
  openIndexWorkspace,
  pushIndexCommit,
  remoteHeadOf,
  runGit,
  syncIndexWorkspace,
  tailOf,
  verifyIndexPushed,
  worktreeOf,
} from './market-index-transaction.mjs';

export { MarketIndexError };
export {
  claimBlockOf,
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
  const problem = claimBlockOf(claim, name, unit);
  if (problem !== undefined) throw new MarketIndexError(problem, 'market-owner');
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
  const raw = readJsonValue(file);
  if (raw === undefined) return { sources: [], selected: null };
  try { return parseMarketSources(raw).payload; } catch { return { sources: [], selected: null }; }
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
    const payload = readSources(join(marketIndexBase(workbenchRootOf(home)), 'sources.json'));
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

export async function marketClaim({ plan, exec, home, name, unit, publisher }) {
  const workdir = await worktreeOf(plan, exec, home);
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

async function pushEntry({ exec, workdir, branch, baseSha, write, manifest, action, message, report, setPhase, failureOf }) {
  const key = action === 'artifacts' ? 'artifactCommit' : 'indexCommit';
  const flag = action === 'artifacts' ? 'artifactPushed' : 'indexPushed';
  return await pushIndexCommit({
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

async function resumedUpdateOf({ exec, workdir, branch, resume, base, report }) {
  if (typeof resume?.indexCommit !== 'string' || resume.indexCommit === '' || resume.indexPushed !== true) {
    return undefined;
  }
  const remote = await remoteHeadOf(exec, workdir, branch);
  if (remote !== resume.indexCommit) return undefined;
  report({ phase: 'remote-checked', indexCommit: resume.indexCommit, indexPushed: true });
  return {
    ...base,
    ...(typeof resume.path === 'string' ? { path: resume.path } : {}),
    commit: typeof resume.artifactCommit === 'string' ? resume.artifactCommit : resume.indexCommit,
    updated: true,
    resumed: true,
  };
}

async function artifactSourceOf({
  plan,
  exec,
  root,
  manifest,
  options,
  workdir,
  branch,
  baseSha,
  entryName,
  claimInput,
  dir,
  report,
  setPhase,
}) {
  const artifactFiles = artifactFilesOf(exec, root, manifest, options.files);
  const sources = artifactSourcesOf(root, artifactFiles);
  report({ phase: 'artifacts' });
  let artifactPath;
  const artifactSha = await pushEntry({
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
    setPhase,
    failureOf: ({ code, reason, sha }) =>
      artifactPushErrorOf({ workdir, branch, code, reason, sha }),
  });
  return {
    source: { type: 'git', url: plan.source.url, commit: artifactSha, path: artifactPath },
    artifactPath,
  };
}

function writeIndexEntryOf({ plan, workdir, dir, manifest, versionRecord, options, claimInput }) {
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
}

function publishSourceFor(plan, publish) {
  if (plan.policy === 'artifacts-in-repo') return undefined;
  const source = publishSourceOf(publish ?? {});
  if (source === undefined) throw new MarketIndexError('该出口没有可写入索引的 source（tarball 不进入索引）', 'index-write');
  if (source.type === 'npm' && source.registry === 'https://registry.npmjs.org/') delete source.registry;
  return source;
}

async function verifyUpdatedIndexOf({ exec, workdir, branch, plan, setPhase }) {
  await verifyIndexPushed({
    exec,
    workdir,
    branch,
    describe: ({ headSha, remoteHead }) => {
      setPhase('remote-check');
      return pushVerifyErrorOf({ action: 'update', policy: plan.policy, branch, remoteHead, headSha });
    },
  });
}

export async function updateMarketIndex(options) {
  const { plan, exec, home, root, manifest, version, publish, now, resume, onStep } = options;
  const unit = options.unit ?? unitOf(manifest);
  const publisher = options.publisher ?? authorTextOf(manifest);
  const entryName = `${manifest.name}@${version}`;
  const claimPath = marketArtifactRoot(manifest.name);
  let base = { kind: 'git', url: plan.source.url, entry: entryName };
  let phase = 'start';
  const setPhase = (next) => {
    phase = next;
  };
  const report = stepReporter(onStep, setPhase);
  try {
    const { workdir, dir, branch } = await openIndexWorkspace({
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
    const resumed = await resumedUpdateOf({ exec, workdir, branch, resume, base, report });
    if (resumed !== undefined) return resumed;
    const baseSha = await syncIndexWorkspace({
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
    const artifact =
      plan.policy === 'artifacts-in-repo'
        ? await artifactSourceOf({
            plan,
            exec,
            root,
            manifest,
            options,
            workdir,
            branch,
            baseSha,
            entryName,
            claimInput,
            dir,
            report,
            setPhase,
          })
        : undefined;
    const source = artifact?.source ?? publishSourceFor(plan, publish);
    const versionRecord = versionRecordOf({ manifest, version, source, at: now() });
    report({ phase: 'index' });
    const indexSha = await pushEntry({
      exec,
      workdir,
      branch,
      baseSha,
      manifest,
      report,
      write: () => writeIndexEntryOf({ plan, workdir, dir, manifest, versionRecord, options, claimInput }),
      message: `chore(market): ${entryName}`,
      action: 'index',
      setPhase,
      failureOf: ({ code, reason, sha }) => indexPushErrorOf({ code, reason, sha }),
    });
    await verifyUpdatedIndexOf({ exec, workdir, branch, plan, setPhase });
    report({ phase: 'remote-checked' });
    return {
      ...base,
      ...(artifact?.artifactPath === undefined ? {} : { path: artifact.artifactPath }),
      commit: source.type === 'git' ? source.commit : indexSha,
      updated: true,
      phase: 'done',
    };
  } catch (error) {
    return failureEnvelopeOf(error, base, phase);
  }
}

export async function refreshMarketEntry(options) {
  const { plan, exec, home, manifest } = options;
  const publisher = options.publisher ?? authorTextOf(manifest);
  const unit = options.unit ?? unitOf(manifest);
  let base = { kind: 'git', url: plan.source.url, entry: manifest.name };
  let phase = 'start';
  try {
    const { workdir, dir, branch } = await openIndexWorkspace({
      plan,
      exec,
      home,
      onBranch: (next) => {
        base = { ...base, branch: next };
      },
    });
    const baseSha = await syncIndexWorkspace({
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
    const commit = await pushIndexCommit({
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
    await verifyIndexPushed({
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

export async function initializeMarketRepo(options) {
  const { exec, home, url, dir, ref, indexPath = MARKET_DIR, readme = true } = options;
  const root = workbenchRootOf(home);
  const source = dir !== undefined
    ? { kind: 'git', url: '', localPath: resolve(dir) }
    : { kind: 'git', url: String(url ?? '').trim() };
  const git = (args, workdir) => {
    const out = exec('git', ['-C', workdir, ...args], { capture: true, allowFailure: true });
    return { status: out.status, stdout: out.stdout ?? '', stderr: out.stderr ?? '' };
  };
  try {
    const result = await initializeIndexWorkspace({
      git,
      root,
      source,
      ...(ref === undefined ? {} : { ref }),
      indexPath,
      readme,
    });
    return {
      ok: true,
      url: result.url,
      branch: result.branch,
      commit: result.commit,
      created: result.created,
      changed: result.changed,
      firstBranch: result.firstBranch,
    };
  } catch (error) {
    if (error instanceof IndexWorkspaceError) throw new MarketIndexError(error.message, error.code, error.command);
    throw error;
  }
}

export async function marketPublishedVersions({ plan, exec, home, name, warn = () => {} }) {
  try {
    const workdir = await worktreeOf(plan, exec, home);
    const entry = readWorktreeIndex(workdir, plan.source.path).plugins.find((one) => one.name === name);
    return entry?.versions.map((one) => one.version) ?? [];
  } catch (error) {
    warn(messageOf(error));
    return [];
  }
}

export async function verifyMarketArtifact({ plan, exec, home, name, path, commit }) {
  const workdir = await worktreeOf(plan, exec, home);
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
