import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  authorPartsOf,
  authorTextOf,
  gitUrlOk,
  marketArtifactRoot,
  marketEntryMetaOf,
  marketSourceOf,
  publishDestinationOf,
  publishableSourcesOf,
  sortMarketVersions,
} from '@dsh-workbench/shared/host-internal/supply';

export class MarketIndexError extends Error {
  constructor(message, step, command) {
    super(message);
    this.name = 'MarketIndexError';
    this.step = step;
    this.command = command;
  }
}

export function shortOf(value) {
  return typeof value === 'string' && value.length >= 7 ? value.slice(0, 7) : String(value ?? '');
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

export const INDEX_UNCONFIGURED_MESSAGE =
  '这台机器尚未配置可写的 git 模块来源。请提供一个可推送的 git 仓库（或它在本机的 clone 路径），将其配置为模块来源并创建一份 market/。';

const ENTRY_META_KEYS = ['title', 'description', 'author', 'homepage', 'metadata'];

function statedPolicy(value) {
  return value === 'artifacts-in-repo' || value === 'catalog-only' ? value : undefined;
}

function refusal(message) {
  return { ok: false, code: 'index-write', message };
}

function planOf(raw, cli, fallbackPolicy, origin) {
  if (raw === null || typeof raw !== 'object') return undefined;
  if (raw.kind !== 'git') return undefined;
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  const localPath = typeof raw.localPath === 'string' && raw.localPath.trim() !== '' ? resolve(raw.localPath.trim()) : '';
  if (url === '' && localPath === '') return undefined;
  if (url !== '' && !gitUrlOk(url)) return undefined;
  const ref = (cli?.indexRef ?? (typeof raw.ref === 'string' ? raw.ref : '')).trim();
  const path = (cli?.indexPath ?? (typeof raw.path === 'string' ? raw.path : '')).trim();
  const fromArgument = statedPolicy(cli?.indexPolicy);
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

export function indexPlanFromArgument({ asked, resolvedPath, isDirectory, remoteUrl = '', cli }) {
  if (isDirectory) {
    const plan = planOf(
      { kind: 'git', url: remoteUrl, localPath: resolvedPath },
      cli,
      'artifacts-in-repo',
      'argument',
    );
    if (plan === undefined) {
      return refusal(`--index 指向的目录不是 git 仓库或没有 origin：${resolvedPath}`);
    }
    return { ok: true, plan };
  }
  if (!gitUrlOk(asked)) {
    return refusal(`--index 仅接受 none / 目录 / git 地址（收到「${asked}」）`);
  }
  return { ok: true, plan: planOf({ kind: 'git', url: asked }, cli, 'catalog-only', 'argument') };
}

export function indexPlanFromSources(payload, cli) {
  const asked = (cli?.indexSource ?? '').trim();
  const found = publishDestinationOf(payload, asked);
  if (found === undefined && asked !== '') {
    const matched = marketSourceOf(payload, asked);
    if (matched === undefined) {
      const known = payload.sources.map((one) => one.id).join('、') || '（空）';
      return refusal(`没有这个模块来源：${asked}。现有的：${known}`);
    }
    return refusal(`模块来源 ${asked} 是 http 地址，只能读取，不能作为发布目的地`);
  }
  if (found === undefined && asked === '') {
    const publishable = publishableSourcesOf(payload);
    if (publishable.length > 1) {
      const ids = publishable.map((one) => one.id).join('、');
      return refusal(`有多个可发布的模块来源（${ids}）—— 请用 --index-source 指定发布到哪一个`);
    }
  }
  const plan = planOf(found ?? null, cli, 'catalog-only', 'sources');
  const next =
    plan === undefined || found === undefined || typeof found.id !== 'string'
      ? plan
      : { ...plan, sourceId: found.id };
  return { ok: true, plan: next };
}

const WORKSPACE_PREFIX = 'workspace:';
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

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
  switch (claim.state) {
    case 'unit-taken':
      return (
        `市场里 ${claim.entry} 已经用了模块标识 ${unit} —— 两个模块不能共用一个标识，安装在一起会冲突。` +
        '请为该模块更换一个 unit（dsh.workbench.unit）后重新发布；该条目如果已经废弃，请索引维护者删除或更换它的 unit。'
      );
    case 'path-taken':
      return (
        `市场仓库里的 ${marketArtifactRoot(name)} 已被 ${claim.entry} 占用 —— 一个包名对应的产物路径只能由一个条目使用。` +
        '请更换包名后重新发布；该条目如果已经废弃，请索引维护者先处理。'
      );
    case 'conflict':
      return (
        `市场里 ${name} 已经有主了（${claim.owner ?? '未署名'}），同一个名称不能再由其他人发布。` +
        '如需发布，请更换为带团队 scope 的包名；如果你是原作者（仅更换机器或署名），请用 author 参数带上原署名重新发布（CLI 为 --author）；' +
        '确实需要接手，请索引维护者将该条目的 owner 改为你。'
      );
    default:
      throw new Error(`没有可发布的 claim 文案：${claim.state}`);
  }
}

export function claimBlockOf(claim, name, unit) {
  switch (claim.state) {
    case 'new':
    case 'owned':
    case 'unowned':
    case 'unknown':
      return undefined;
    case 'conflict':
    case 'unit-taken':
    case 'path-taken':
      return claimProblemText(name, claim, unit);
    default:
      throw new Error(`未知的 claim 状态：${claim.state}`);
  }
}

export function missingPublisherText() {
  return '市场里一个名字要有主人：请给 package.json 补上 author，或用 author 参数传入署名（CLI 为 --author），再发布。';
}

export function unitOf(manifest) {
  const unit = manifest?.dsh?.workbench?.unit;
  return typeof unit === 'string' ? unit.trim() : '';
}

export function identityOf(manifest) {
  const { name, email } = authorPartsOf(manifest);
  if (name === '') return undefined;
  return email === '' ? { name } : { name, email };
}

export function publishSourceOf(publish) {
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

export function versionRecordOf(input) {
  const dsh = input.manifest.engines?.dsh;
  return {
    version: input.version,
    publishTimestamp: Math.floor(input.at / 1000),
    source: input.source,
    ...(typeof dsh === 'string' && dsh.trim() !== '' ? { engines: { dsh: dsh.trim() } } : {}),
  };
}

function newEntryOf(manifest, versionRecord) {
  const owner = authorTextOf(manifest);
  return {
    name: manifest.name,
    ...(owner === '' ? {} : { owner }),
    ...marketEntryMetaOf(manifest),
    versions: [versionRecord],
  };
}

export function indexEntryOf(input) {
  return newEntryOf(input.manifest, versionRecordOf(input));
}

export function withEntryMeta(existing, meta) {
  const next = { ...existing };
  for (const key of ENTRY_META_KEYS) {
    if (Object.hasOwn(meta, key)) next[key] = meta[key];
    else delete next[key];
  }
  return next;
}

export function upsertIndexEntry({ current, manifest, versionRecord, metadata, labels, category }) {
  let next;
  if (current === undefined) {
    next = newEntryOf(manifest, versionRecord);
  } else {
    next = { ...current, versions: sortMarketVersions([versionRecord, ...current.versions]) };
    if (metadata === true) {
      const merged = { ...next, ...marketEntryMetaOf(manifest) };
      if (current.owner !== undefined) merged.owner = current.owner;
      next = merged;
    }
  }
  return mergeEntryCategory(mergeEntryLabels(next, labels), category);
}

export function refreshMetaOf({ existing, manifest, labels, category }) {
  const meta = marketEntryMetaOf(manifest);
  const keptLabels =
    Array.isArray(labels) && labels.length > 0 ? [...labels] : (existing.metadata?.labels ?? []);
  const keptCategory =
    typeof category === 'string' && category !== '' ? category : (existing.metadata?.category ?? '');
  const metadata = { ...(meta.metadata ?? {}) };
  if (keptLabels.length === 0) delete metadata.labels;
  else metadata.labels = keptLabels;
  if (keptCategory === '') delete metadata.category;
  else metadata.category = keptCategory;
  meta.metadata = metadata;
  return meta;
}

export function pushCommandText(workdir, branch) {
  return `git -C ${workdir} push origin HEAD:refs/heads/${branch}`;
}

export function artifactPushErrorOf({ workdir, branch, code, reason, sha }) {
  return new MarketIndexError(
    `产物提交无法推送（分支保护或权限）：本地 commit ${sha}；完成合并或授予权限后请告知，以便补充索引。${reason}`,
    code,
    pushCommandText(workdir, branch),
  );
}

export function indexPushErrorOf({ code, reason, sha }) {
  const message =
    code === 'git-market-protected' || code === 'git-auth'
      ? `模块已进入仓库、索引未更新（本地 commit ${sha}）：${reason}`
      : reason;
  return new MarketIndexError(message, code);
}

export function pushVerifyErrorOf({ action, policy, branch, remoteHead, headSha }) {
  const where = `远端 ${branch} 是 ${shortOf(remoteHead)}，本地是 ${shortOf(headSha)}`;
  const message =
    action === 'update'
      ? `${policy === 'artifacts-in-repo' ? '两个 commit 未能全部推送' : '索引提交未能推送'}：${where}`
      : action === 'refresh'
        ? `索引未能推送：${where}`
        : `初始化提交未能推送：${where}`;
  return new MarketIndexError(message, 'git-market-pushed');
}

export function initPushErrorOf({ workdir, branch, code, reason }) {
  return new MarketIndexError(`初始化提交无法推送：${reason}`, code, pushCommandText(workdir, branch));
}
