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

import { workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';
import {
  MARKET_ENTRIES_README_LINES,
  MARKET_INDEX_README_LINES,
  authorPartsOf,
  authorTextOf,
  claimOf,
  gitUrlOk,
  marketArtifactPath,
  marketArtifactRoot,
  marketEntryFileOf,
  marketEntryFilesOfLegacy,
  marketEntryMetaOf,
  marketIndexDirOf,
  marketSourceOf,
  parseMarketIndexJson,
  parseMarketSources,
  publishDestinationOf,
  publishableSourcesOf,
  readPublishedMarket,
  sortMarketVersions,
} from '@dsh-workbench/shared/host-internal/supply';

import { localPackOf, modulePackProblems, normalizePackPath, safePackPath } from '../support/pack-files.mjs';
import { parseOptions } from '../support/options.mjs';
import {
  MarketIndexError,
  assertClean,
  currentBranch,
  forgetIndexedVersion,
  failureEnvelopeOf,
  messageOf,
  openIndexWorkspace,
  pushIndexCommit,
  remoteHeadOf,
  revOf,
  runGit,
  shortOf,
  syncIndexWorkspace,
  tailOf,
  verifyIndexPushed,
  worktreeOf,
} from './market-index-transaction.mjs';

export { MarketIndexError };

const MARKET_DIR = MARKET_INDEX_DIR;
const LEGACY_FILE = MARKET_INDEX_PATH;
const SAFE_PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const WORKSPACE_PREFIX = 'workspace:';
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const ENTRY_META_KEYS = ['title', 'description', 'author', 'homepage', 'metadata'];
const INDEX_OPTIONS = {
  values: ['--index', '--index-source', '--index-ref', '--index-path', '--index-policy'],
};

function statedPolicy(value) {
  return value === 'artifacts-in-repo' || value === 'catalog-only' ? value : undefined;
}

export function sanitizeManifest(manifest) {
  const next = globalThis.structuredClone(manifest);
  delete next.scripts;
  for (const field of DEP_FIELDS) {
    const deps = next[field];
    if (deps === null || typeof deps !== 'object' || Array.isArray(deps)) continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec === 'string' && spec.trim().startsWith(WORKSPACE_PREFIX)) delete deps[name];
    }
    if (Object.keys(deps).length === 0) delete next[field];
  }
  return next;
}

export function claimProblemText(name, claim, unit) {
  if (claim.state === 'unit-taken') {
    return (
      `市场里 ${claim.entry} 已经用了模块标识 ${unit} —— 两个模块不能共用一个标识，安装在一起会冲突。` +
      '请为该模块更换一个 unit（dsh.workbench.unit）后重新发布；该条目如果已经废弃，请索引维护者删除或更换它的 unit。'
    );
  }
  if (claim.state === 'path-taken') {
    return (
      `市场仓库里的 ${marketArtifactRoot(name)} 已被 ${claim.entry} 占用 —— 一个包名对应的产物路径只能由一个条目使用。` +
      '请更换包名后重新发布；该条目如果已经废弃，请索引维护者先处理。'
    );
  }
  return (
    `市场里 ${name} 已经有主了（${claim.owner ?? '未署名'}），同一个名称不能再由其他人发布。` +
    '如需发布，请更换为带团队 scope 的包名；如果你是原作者（仅更换机器或署名），请用 author 参数带上原署名重新发布（CLI 为 --author）；' +
    '确实需要接手，请索引维护者将该条目的 owner 改为你。'
  );
}

export function missingPublisherText() {
  return '市场里一个名字要有主人：请给 package.json 补上 author，或用 author 参数传入署名（CLI 为 --author），再发布。';
}

function unitOf(manifest) {
  const unit = manifest?.dsh?.workbench?.unit;
  return typeof unit === 'string' ? unit.trim() : '';
}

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

function withEntryMeta(existing, meta) {
  const next = { ...existing };
  for (const key of ENTRY_META_KEYS) {
    if (Object.hasOwn(meta, key)) next[key] = meta[key];
    else delete next[key];
  }
  return next;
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

export function identityOf(manifest) {
  const { name, email } = authorPartsOf(manifest);
  if (name === '') return undefined;
  return email === '' ? { name } : { name, email };
}

export function mergeEntryLabels(entry, labels) {
  if (!Array.isArray(labels) || labels.length === 0) return entry;
  const wanted = [...labels];
  if (isDeepStrictEqual(entry.metadata?.labels ?? [], wanted)) return entry;
  return { ...entry, metadata: { ...(entry.metadata ?? {}), labels: wanted } };
}

export function mergeEntryCategory(entry, category) {
  if (typeof category !== 'string' || category === '') return entry;
  if (entry.metadata?.category === category) return entry;
  return { ...entry, metadata: { ...(entry.metadata ?? {}), category } };
}

export function indexEntryOf(input) {
  const owner = authorTextOf(input.manifest);
  return {
    name: input.manifest.name,
    ...(owner === '' ? {} : { owner }),
    ...marketEntryMetaOf(input.manifest),
    versions: [versionRecordOf(input)],
  };
}

export function versionRecordOf(input) {
  const dsh = input.manifest.engines?.dsh;
  return {
    version: input.version,
    publishTimestamp: Math.floor(input.at / 1000),
    source: input.source,
    ...(typeof dsh === 'string' && dsh.trim() !== '' ? { engines: { dsh: dsh.trim() } } : {}),
  };
}

function readSources(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parseMarketSources(parsed).payload;
  } catch {
    return { sources: [], selected: null };
  }
}

function planOf(raw, options, fallbackPolicy, origin) {
  if (raw === null || typeof raw !== 'object') return undefined;
  if (raw.kind !== 'git') return undefined;
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  const localPath = typeof raw.localPath === 'string' && raw.localPath.trim() !== '' ? resolve(raw.localPath.trim()) : '';
  if (url === '' && localPath === '') return undefined;
  if (url !== '' && !gitUrlOk(url)) return undefined;
  const ref = (options.value('--index-ref') ?? (typeof raw.ref === 'string' ? raw.ref : '')).trim();
  const path = (options.value('--index-path') ?? (typeof raw.path === 'string' ? raw.path : '')).trim();
  const fromArgument = statedPolicy(options.value('--index-policy'));
  const fromSource = statedPolicy(raw.policy);
  return {
    source: {
      kind: 'git',
      url,
      ...(ref === '' ? {} : { ref }),
      ...(path === '' ? {} : { path }),
      ...(localPath === '' ? {} : { localPath }),
    },
    policy: fromArgument ?? fromSource ?? fallbackPolicy,
    policyStated: fromArgument !== undefined || fromSource !== undefined,
    origin,
  };
}

export function resolveIndexPlan({ args = [], options, home, exec }) {
  const parsed = options ?? parseOptions(args, INDEX_OPTIONS);
  const asked = (parsed.value('--index') ?? 'auto').trim();
  if (asked === 'none') return undefined;
  const plan =
    asked !== 'auto' && asked !== ''
      ? planFromArgument(asked, parsed, exec)
      : planFromSources(join(workbenchRootOf(home), 'market-index', 'sources.json'), parsed);
  if (plan === undefined) {
    if (asked === 'auto' || asked === '') return undefined;
    throw new MarketIndexError(
      `这台机器尚未配置可写的 git 模块来源。请提供一个可推送的 git 仓库（或它在本机的 clone 路径），将其配置为模块来源并创建一份 ${MARKET_DIR}/。`,
      'index-write',
    );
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

function planFromArgument(asked, options, exec) {
  const asDir = resolve(asked);
  if (existsSync(asDir)) {
    const remote = exec('git', ['-C', asDir, 'remote', 'get-url', 'origin'], { capture: true, allowFailure: true });
    const url = remote.status === 0 ? remote.stdout.trim() : '';
    const plan = planOf({ kind: 'git', url, localPath: asDir }, options, 'artifacts-in-repo', 'argument');
    if (plan === undefined) {
      throw new MarketIndexError(`--index 指向的目录不是 git 仓库或没有 origin：${asDir}`, 'index-write');
    }
    return plan;
  }
  if (!gitUrlOk(asked)) {
    throw new MarketIndexError(`--index 仅接受 none / 目录 / git 地址（收到「${asked}」）`, 'index-write');
  }
  return planOf({ kind: 'git', url: asked }, options, 'catalog-only', 'argument');
}

function planFromSources(file, options) {
  const payload = readSources(file);
  const asked = (options.value('--index-source') ?? '').trim();
  const found = publishDestinationOf(payload, asked);
  if (found === undefined && asked !== '') {
    const matched = marketSourceOf(payload, asked);
    if (matched === undefined) {
      const known = payload.sources.map((one) => one.id).join('、') || '（空）';
      throw new MarketIndexError(`没有这个模块来源：${asked}。现有的：${known}`, 'index-write');
    }
    throw new MarketIndexError(`模块来源 ${asked} 是 http 地址，只能读取，不能作为发布目的地`, 'index-write');
  }
  if (found === undefined && asked === '') {
    const publishable = publishableSourcesOf(payload);
    if (publishable.length > 1) {
      const ids = publishable.map((one) => one.id).join('、');
      throw new MarketIndexError(`有多个可发布的模块来源（${ids}）—— 请用 --index-source 指定发布到哪一个`, 'index-write');
    }
  }
  const plan = planOf(found ?? null, options, 'catalog-only', 'sources');
  return plan === undefined || found === undefined || typeof found.id !== 'string'
    ? plan
    : { ...plan, sourceId: found.id };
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
  if (!SAFE_PACKAGE_NAME.test(name)) {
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

function publishSourceOf(publish) {
  if (publish.git !== undefined) {
    return {
      type: 'git',
      url: publish.git.url,
      commit: publish.git.commit,
      ...(publish.git.path === undefined || publish.git.path === '' || publish.git.path === '.'
        ? {}
        : { path: publish.git.path }),
    };
  }
  if (publish.registry !== undefined && publish.registry !== '') {
    return { type: 'npm', registry: publish.registry };
  }
  return undefined;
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
          new MarketIndexError(
            `产物提交无法推送（分支保护或权限）：本地 commit ${sha}；完成合并或授予权限后请告知，以便补充索引。${reason}`,
            code,
            `git -C ${workdir} push origin HEAD:refs/heads/${branch}`,
          ),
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
        const owner = authorTextOf(manifest);
        let next;
        if (current === undefined) {
          next = {
            name: manifest.name,
            ...(owner === '' ? {} : { owner }),
            ...marketEntryMetaOf(manifest),
            versions: [versionRecord],
          };
        } else {
          next = { ...current, versions: sortMarketVersions([versionRecord, ...current.versions]) };
          if (options.metadata === true) {
            const merged = { ...next, ...marketEntryMetaOf(manifest) };
            if (current.owner !== undefined) merged.owner = current.owner;
            next = merged;
          }
        }
        next = mergeEntryLabels(next, options.labels);
        next = mergeEntryCategory(next, options.category);
        writeEntryFile(workdir, dir, next);
      },
      message: `chore(market): ${entryName}`,
      action: 'index',
      setPhase: (next) => {
        phase = next;
      },
      failureOf: ({ code, reason, sha }) =>
        new MarketIndexError(
          code === 'git-market-protected' || code === 'git-auth'
            ? `模块已进入仓库、索引未更新（本地 commit ${sha}）：${reason}`
            : reason,
          code,
        ),
    });
    verifyIndexPushed({
      exec,
      workdir,
      branch,
      describe: ({ headSha, remoteHead }) => {
        phase = 'remote-check';
        return new MarketIndexError(
          `${plan.policy === 'artifacts-in-repo' ? '两个 commit 未能全部推送' : '索引提交未能推送'}：` +
            `远端 ${branch} 是 ${shortOf(remoteHead)}，本地是 ${shortOf(headSha)}`,
          'git-market-pushed',
        );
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
    const meta = marketEntryMetaOf(manifest);
    const keptLabels = Array.isArray(options.labels) && options.labels.length > 0
      ? [...options.labels]
      : (existing.metadata?.labels ?? []);
    const keptCategory = typeof options.category === 'string' && options.category !== ''
      ? options.category
      : (existing.metadata?.category ?? '');
    const metadata = { ...(meta.metadata ?? {}) };
    if (keptLabels.length === 0) delete metadata.labels;
    else metadata.labels = keptLabels;
    if (keptCategory === '') delete metadata.category;
    else metadata.category = keptCategory;
    meta.metadata = metadata;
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
        return new MarketIndexError(
          `索引未能推送：远端 ${branch} 是 ${shortOf(remoteHead)}，本地是 ${shortOf(headSha)}`,
          'git-market-pushed',
        );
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
      describe: ({ code, reason }) =>
        new MarketIndexError(
          `初始化提交无法推送：${reason}`,
          code,
          `git -C ${workdir} push origin HEAD:refs/heads/${branch}`,
        ),
    });
    verifyIndexPushed({
      exec,
      workdir,
      branch,
      describe: ({ headSha, remoteHead }) =>
        new MarketIndexError(
          `初始化提交未能推送：远端 ${branch} 是 ${shortOf(remoteHead)}，本地是 ${shortOf(headSha)}`,
          'git-market-pushed',
        ),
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
