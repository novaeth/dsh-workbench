import { isDeepStrictEqual } from 'node:util';
import { RELEASE_TARGETS as TARGETS } from '@dsh-workbench/shared/contract/protocol/release';
import {
  highestVersionOf,
  nextPublishVersionOf,
  publishVersionOf,
} from '@dsh-workbench/shared/host-internal/runtime';

import {
  authorTextOf,
  categoryOfManifest,
  labelsOfManifest,
  sameRegistryAddress,
} from '@dsh-workbench/shared/host-internal/supply';
import { missingPublisherText } from '../market/market-index.mjs';
import { changelogProblemFor } from './changelog.mjs';
import { NeedsUser, ReleaseError, normalizeRegistry } from './release-util.mjs';

const PUBLIC_REGISTRIES = ['https://registry.npmjs.org/', 'https://registry.npmmirror.com/'];
const MODE_NAMES = ['refresh', 'verify', 'preflight', 'index-only', 'dry-run', 'resume'];

function kebabOf(name) {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function flagHas(flags, name) {
  if (flags === null || typeof flags !== 'object') return false;
  if (typeof flags.has === 'function') return flags.has(`--${kebabOf(name)}`) === true || flags.has(name) === true;
  return flags[name] === true;
}

function flagValue(flags, name) {
  if (flags === null || typeof flags !== 'object') return undefined;
  if (typeof flags.value === 'function') return flags.value(`--${kebabOf(name)}`);
  return flags[name];
}

function askedValue(facts, name) {
  const asked = facts.asked;
  if (typeof asked === 'string') return name === 'target' ? asked : undefined;
  if (asked !== null && typeof asked === 'object') {
    if (asked[name] !== undefined) return asked[name];
    if (typeof asked.value === 'function') return asked.value(`--${kebabOf(name)}`);
  }
  return flagValue(facts.flags, name);
}

function manifestAtVersionOf(base, version) {
  return version === base.version ? { ...base } : { ...base, version };
}

function titledManifestOf(manifest, title) {
  return title === undefined ? manifest : { ...manifest, title };
}

function definedListOf(...items) {
  return items.filter((one) => one !== undefined);
}

function tailKindsOf({ mode, target, workspaceOnly, indexPlan }) {
  if (mode === 'dry-run') return ['finish'];
  if (workspaceOnly) {
    return target === 'git'
      ? [...(mode === 'index-only' ? [] : ['writeManifest']), 'publish', 'verify', 'finish']
      : [...(mode === 'index-only' ? [] : ['writeManifest']), 'finish'];
  }
  if (target === 'market') return ['index', ...(mode === 'index-only' ? [] : ['writeManifest']), 'finish'];
  if (target === 'tarball') {
    return [...(mode === 'index-only' ? [] : ['writeManifest']), 'publish', 'verify', 'finish'];
  }
  const afterVerify = indexPlan === undefined ? [] : ['index'];
  if (target === 'git' && mode === 'index-only') return ['verify', ...afterVerify, 'finish'];
  return [...(mode === 'index-only' ? [] : ['writeManifest']), 'publish', 'verify', ...afterVerify, 'finish'];
}

function versionExistsOf(facts) {
  const exists = facts.versionExists;
  if (typeof exists === 'function') return (version) => exists(version) === true;
  if (exists instanceof Set) return (version) => exists.has(version);
  if (Array.isArray(exists)) return (version) => exists.includes(version);
  return () => false;
}

function cloneOf(value) {
  return globalThis.structuredClone(value);
}

export function isPublicRegistry(registry) {
  return PUBLIC_REGISTRIES.some((one) => sameRegistryAddress(registry, one));
}

export function releaseTargetOf({ asked, flags, indexPlan, registryConfigured }) {
  const askedTarget = typeof asked === 'string' ? asked : flagValue(asked, 'target');
  if (askedTarget !== undefined) {
    if (!TARGETS.includes(askedTarget)) throw new ReleaseError(`--target 仅接受 ${TARGETS.join(' / ')}`);
    return askedTarget;
  }
  if (flagHas(flags, 'public')) return 'public';
  if (flagHas(flags, 'git')) return 'git';
  if (flagValue(flags, 'out') !== undefined) return 'tarball';
  const flagged = normalizeRegistry(flagValue(flags, 'registry') ?? '');
  if (flagged !== '') return isPublicRegistry(flagged) ? 'public' : 'team';
  if (indexPlan?.policy === 'artifacts-in-repo') return 'market';
  const configured = normalizeRegistry(registryConfigured ?? '');
  if (configured !== '') return isPublicRegistry(configured) ? 'public' : 'team';
  return 'tarball';
}

function targetOfFacts(facts, modeFlags) {
  const { manifest, indexPlan, state, journal } = facts;
  const askedTarget = askedValue(facts, 'target');
  const resumeFlag = modeFlags.resume || modeFlags.indexOnly;
  if (modeFlags.indexOnly) {
    if (typeof journal?.target !== 'string') throw new ReleaseError('发布记录中没有出口 —— 请重新发布一次');
    return journal.target;
  }
  const resumeTarget =
    resumeFlag && askedTarget === undefined && typeof journal?.target === 'string' ? journal.target : undefined;
  const stateTarget =
    modeFlags.verify && askedTarget === undefined && TARGETS.includes(state?.target) ? state.target : undefined;
  return (
    resumeTarget ??
    stateTarget ??
    releaseTargetOf({
      manifest,
      asked: askedTarget,
      flags: facts.flags,
      indexPlan,
      registryConfigured: facts.registryConfigured,
    })
  );
}

function marketIndexGuardOf(target, indexPlan) {
  if (target !== 'market') return;
  if (indexPlan === undefined) {
    throw new ReleaseError(
      '没有可写的 git 模块来源 —— 请用 --index <仓库> 指定，或先在「模块市场 → 发现」中初始化索引',
    );
  }
  if (indexPlan.policy === 'artifacts-in-repo') return;
  if (indexPlan.policyStated !== true) {
    throw new NeedsUser(
      'index-write',
      indexPlan.origin === 'argument'
        ? '该索引仓库默认仅作为目录。要向其发布产物，请添加 --index-policy artifacts-in-repo 后重新运行。'
        : '该模块来源尚未设为可发布。请到「模块市场 → 发现 → 模块来源」点击「设为可发布」，再重新发布。',
      undefined,
      {
        target: 'market',
        ...(indexPlan.origin === 'argument' ? {} : { enableTool: 'workbench_market_enable' }),
        ...(indexPlan.sourceId === undefined ? {} : { sourceId: indexPlan.sourceId }),
        ...(indexPlan.source.url === '' ? {} : { sourceUrl: indexPlan.source.url }),
      },
    );
  }
  throw new ReleaseError(
    '该模块来源是 catalog-only：只接收目录，不存放产物。请使用 --index-policy artifacts-in-repo，或更换为可写仓库',
  );
}

function versionOfFacts(facts, mode, manifest, askedVersion, frozenVersion) {
  if (mode === 'refresh') return manifest.version;
  if (mode === 'verify') return askedVersion ?? facts.state?.version ?? manifest.version;
  if (mode === 'index-only') {
    if (frozenVersion === undefined) throw new ReleaseError('发布记录中没有版本号 —— 请重新发布一次');
    return frozenVersion;
  }
  if (frozenVersion !== undefined) return frozenVersion;
  const published = facts.published ?? [];
  const exists = versionExistsOf(facts);
  if (askedVersion === undefined) {
    const next = nextPublishVersionOf({ local: manifest.version, published, taken: exists });
    if (next === undefined) throw new ReleaseError('无法自动增加版本号 —— 请手动指定 --version');
    return next;
  }
  const latestPublished = highestVersionOf(published);
  const decision = publishVersionOf({ local: manifest.version, latestPublished, asked: askedVersion });
  if (decision.kind === 'resolved') {
    if (exists(decision.version)) throw new ReleaseError(`${decision.version} 已被占用 —— 请更换版本`);
    return decision.version;
  }
  if (decision.kind === 'invalid' && decision.source === 'bump') {
    throw new ReleaseError(`无法读取当前版本号：${String(manifest.version)}`);
  }
  if (decision.kind === 'invalid') {
    throw new ReleaseError(`--version 仅接受 patch / minor / major / x.y.z（收到「${askedVersion}」）`);
  }
  if (decision.kind === 'below-local') {
    throw new ReleaseError(`--version ${askedVersion} 低于模块当前版本 ${manifest.version} —— 发布的版本号不能倒退`);
  }
  if (decision.kind === 'not-above-published') {
    throw new ReleaseError(
      `--version ${askedVersion} 不高于市场已发布最高版本 ${decision.latestPublished ?? latestPublished ?? ''} —— 请使用更高的版本`,
    );
  }
  throw new ReleaseError('发布版本决策失败 —— 请重新确认 --version');
}

function resumeCheckOf(facts, resumeFlag, askedTarget, askedVersion) {
  const { journal } = facts;
  if (resumeFlag && askedTarget !== undefined && askedTarget !== journal?.target) {
    throw new ReleaseError(`这条继续运行的记录属于出口 ${String(journal?.target)}，和 --target ${askedTarget} 不一致`);
  }
  if (resumeFlag && askedVersion !== undefined && typeof journal?.version === 'string' && askedVersion !== journal.version) {
    throw new ReleaseError(
      `这条继续运行的记录版本是 ${journal.version}，和 --version ${askedVersion} 不一致`,
      2,
    );
  }
}

function earlyOf(ctx) {
  const { mode, dryRun, preflight, askedVersion, isRegistry, state, target, manifest, targetInfo, releaseVersion } = ctx;
  const earlyRegistry =
    (mode === 'publish' || mode === 'resume' || mode === 'index-only') &&
    !dryRun &&
    !preflight &&
    askedVersion === undefined &&
    isRegistry &&
    state?.status === 'published' &&
    state.target === target &&
    state.name === manifest.name &&
    state.version === manifest.version;
  const earlyGit =
    (mode === 'publish' || mode === 'resume' || mode === 'index-only') &&
    !dryRun &&
    !preflight &&
    askedVersion === undefined &&
    target === 'git' &&
    state?.target === 'git' &&
    state.status === 'committed' &&
    state.tag === targetInfo?.tagOf?.(String(state.version ?? ''));
  const early = earlyRegistry || earlyGit;
  const version = early ? (earlyRegistry ? manifest.version : String(state.version)) : releaseVersion;
  return { early, earlyGit, version };
}

function manifestOf(ctx) {
  const {
    early,
    mode,
    isRegistry,
    baseAuthor,
    manifest,
    releaseVersion,
    targetInfo,
    facts,
    changelogChange,
    target,
  } = ctx;
  if (early) {
    const finalManifest = cloneOf(baseAuthor);
    return { finalManifest, marketManifest: cloneOf(finalManifest), registryChanges: [] };
  }
  if (mode === 'verify') {
    const finalManifest = cloneOf(manifest);
    return { finalManifest, marketManifest: cloneOf(finalManifest), registryChanges: [] };
  }
  if (isRegistry) {
    const nextManifest = { ...baseAuthor };
    const registryChanges = [];
    if (ctx.authorChange !== undefined) registryChanges.push(ctx.authorChange);
    if (facts.license !== undefined && nextManifest.license !== facts.license) {
      nextManifest.license = facts.license;
      registryChanges.push(`license → ${facts.license}`);
    }
    if (nextManifest.repository === undefined && facts.repository !== undefined) {
      nextManifest.repository = facts.repository;
      registryChanges.push('repository ← git remote');
    }
    const publishConfig = {
      ...(nextManifest.publishConfig ?? {}),
      registry: targetInfo.registry,
      access: targetInfo.access,
    };
    if (!isDeepStrictEqual(publishConfig, nextManifest.publishConfig ?? {})) {
      nextManifest.publishConfig = publishConfig;
      registryChanges.push(`publishConfig → ${targetInfo.registry}（${targetInfo.access}）`);
    }
    if (nextManifest.private === true) {
      delete nextManifest.private;
      registryChanges.push('移除 private');
    }
    if (releaseVersion !== nextManifest.version) {
      nextManifest.version = releaseVersion;
      registryChanges.push(`version → ${releaseVersion}`);
    }
    if (changelogChange !== undefined) registryChanges.push(changelogChange);
    return { finalManifest: nextManifest, marketManifest: nextManifest, registryChanges };
  }
  if (mode === 'refresh') {
    const finalManifest = manifestAtVersionOf(baseAuthor, releaseVersion);
    return {
      finalManifest,
      marketManifest: titledManifestOf(finalManifest, facts.cardTitle),
      registryChanges: [],
    };
  }
  const finalManifest = manifestAtVersionOf(baseAuthor, releaseVersion);
  return {
    finalManifest,
    marketManifest: target === 'market' ? titledManifestOf(finalManifest, facts.cardTitle) : finalManifest,
    registryChanges: [],
  };
}

function changesOf(ctx) {
  const {
    early,
    mode,
    isRegistry,
    registryChanges,
    explicitAuthor,
    labelsChange,
    categoryChange,
    authorChange,
    releaseVersion,
    manifest,
    changelogChange,
  } = ctx;
  if (early || mode === 'verify') return [];
  if (isRegistry) return registryChanges;
  if (mode === 'refresh') {
    return definedListOf(
      '市场元数据已刷新',
      explicitAuthor === undefined ? undefined : 'author ← --author',
      labelsChange,
      categoryChange,
    );
  }
  return definedListOf(
    authorChange,
    labelsChange,
    categoryChange,
    releaseVersion === manifest.version ? undefined : `version → ${releaseVersion}`,
    changelogChange,
  );
}

function stepsOf(ctx) {
  const {
    mode,
    target,
    workspaceOnly,
    verify,
    dryRun,
    preflight,
    early,
    earlyGit,
    authorApplied,
    tracking,
    indexOnly,
    writesIndex,
    indexPlan,
    resumeMatchesTree,
    releaseVersion,
    isRegistry,
  } = ctx;
  const steps = [];
  if (mode === 'refresh') {
    if (writesIndex) steps.push({ kind: 'claim', ...(preflight ? {} : { wrapError: true }) });
    if (preflight) {
      steps.push({ kind: 'preflight', refresh: true });
      steps.push({ kind: 'finish' });
    } else {
      steps.push({ kind: 'refresh' });
      if (authorApplied) steps.push({ kind: 'writeManifest' });
      steps.push({ kind: 'finish' });
    }
    return steps;
  }
  if (writesIndex && !workspaceOnly && !verify && !dryRun) steps.push({ kind: 'claim' });
  if (mode === 'publish' || mode === 'resume' || mode === 'preflight') {
    steps.push({ kind: 'changelogGate', ...(early ? { version: releaseVersion } : {}) });
  }
  if (tracking && !indexOnly) steps.push({ kind: 'journal' });
  if (early) {
    if ((mode === 'publish' || mode === 'resume') && authorApplied) steps.push({ kind: 'writeManifest' });
    if (earlyGit) steps.push({ kind: 'publish', early: true, pushOnly: true });
    steps.push({ kind: 'verify', early: true });
    if (indexPlan !== undefined) steps.push({ kind: 'index', early: true });
    steps.push({ kind: 'finish' });
    return steps;
  }
  if (mode === 'verify') {
    steps.push({ kind: 'verify' });
    steps.push({ kind: 'finish' });
    return steps;
  }
  if (
    !resumeMatchesTree &&
    (mode === 'publish' || mode === 'resume' || mode === 'preflight' || mode === 'dry-run')
  ) {
    steps.push({ kind: 'acceptanceGate' });
  }
  if (
    isRegistry &&
    (mode === 'publish' ||
      mode === 'resume' ||
      mode === 'preflight' ||
      mode === 'dry-run' ||
      mode === 'index-only')
  ) {
    steps.push({ kind: 'licenseGate' });
    steps.push({ kind: 'loginGate' });
  }
  if (mode === 'preflight') {
    steps.push({ kind: 'preflight' });
    steps.push({ kind: 'finish' });
    return steps;
  }
  if (mode === 'publish' || mode === 'resume') steps.push({ kind: 'writeChangelog' });
  if (!resumeMatchesTree && (mode === 'publish' || mode === 'resume' || mode === 'dry-run')) {
    steps.push({ kind: 'gate' });
  }
  if (mode === 'publish' || mode === 'resume' || mode === 'dry-run' || mode === 'index-only') {
    const runChecks =
      !resumeMatchesTree && (mode === 'publish' || mode === 'resume' || (mode === 'dry-run' && isRegistry));
    steps.push({ kind: 'checks', pack: true, runChecks });
  }
  for (const kind of tailKindsOf({ mode, target, workspaceOnly, indexPlan })) {
    steps.push({ kind });
  }
  return steps;
}

function planOf(ctx) {
  return {
    mode: ctx.mode,
    target: ctx.target,
    version: ctx.version,
    publisher: ctx.publisher,
    authorChange: ctx.authorChange,
    labels: ctx.labels,
    category: ctx.category,
    tracking: ctx.tracking,
    resumeMatchesTree: ctx.resumeMatchesTree,
    indexOnly: ctx.indexOnly,
    workspaceOnly: ctx.workspaceOnly,
    manifest: ctx.finalManifest,
    marketManifest: ctx.marketManifest,
    rollbackManifest: ctx.rollbackManifest,
    changes: ctx.changes,
    steps: ctx.steps,
  };
}

export function releasePlanOf(facts) {
  const { manifest, state, journal, indexPlan } = facts;
  const booleanFlags = Object.fromEntries(
    ['verify', 'dryRun', 'indexOnly', 'workspaceOnly', 'preflight', 'refresh', 'resume'].map((name) => [
      name,
      flagHas(facts.flags, name),
    ]),
  );
  const { verify, dryRun, indexOnly, workspaceOnly, preflight, refresh, resume } = booleanFlags;
  const askedTarget = askedValue(facts, 'target');
  const askedVersion = askedValue(facts, 'version');
  const askedAuthor = askedValue(facts, 'author');
  const explicitAuthor = typeof askedAuthor === 'string' ? askedAuthor.trim() : undefined;
  const askedCategory = typeof askedValue(facts, 'category') === 'string' ? askedValue(facts, 'category').trim() : '';
  const rawLabels = askedValue(facts, 'labels');
  const askedLabels = Array.isArray(rawLabels) ? [...new Set(rawLabels.map((one) => String(one).trim()))] : [];
  const changelogNote = typeof askedValue(facts, 'changelogNote') === 'string' ? askedValue(facts, 'changelogNote').trim() : '';
  const resumeFlag = resume || indexOnly;
  resumeCheckOf(facts, resumeFlag, askedTarget, askedVersion);
  const target = targetOfFacts(facts, { verify, indexOnly, resume });
  const modeFlags = [refresh, verify, preflight, indexOnly, dryRun, resumeFlag];
  const mode = target === 'local' ? 'local' : (MODE_NAMES[modeFlags.findIndex(Boolean)] ?? 'publish');
  const labels = askedLabels.length > 0 ? askedLabels : labelsOfManifest(manifest);
  const category = askedCategory !== '' ? askedCategory : categoryOfManifest(manifest);
  const authored = facts.authored ?? {};
  const publisher = explicitAuthor ?? (authorTextOf(manifest) || authored.author || '');
  if (mode === 'local') {
    const copy = cloneOf(manifest);
    return planOf({
      mode,
      target,
      version: manifest.version,
      publisher,
      authorChange: undefined,
      labels,
      category,
      tracking: false,
      resumeMatchesTree: false,
      indexOnly,
      workspaceOnly,
      finalManifest: copy,
      marketManifest: cloneOf(manifest),
      rollbackManifest: cloneOf(manifest),
      changes: [],
      steps: [{ kind: 'finish' }],
    });
  }
  marketIndexGuardOf(target, indexPlan);
  if (refresh) {
    if (dryRun) throw new ReleaseError('--refresh 不支持预览：它只修改索引中的标题 / 作者 / 说明 / 标签');
    if (target !== 'market') throw new ReleaseError('--refresh 仅对市场索引有效（--target market）');
    if (indexPlan === undefined) {
      throw new ReleaseError(
        '没有可写的 git 模块来源 —— 请用 --index <仓库> 指定，或先在「模块市场 → 发现」中初始化索引',
      );
    }
  }
  const writesIndex = indexPlan !== undefined && target !== 'local' && target !== 'tarball';
  if (
    writesIndex &&
    !workspaceOnly &&
    !verify &&
    !dryRun &&
    (mode !== 'refresh' || preflight) &&
    publisher === ''
  ) {
    throw new ReleaseError(missingPublisherText());
  }
  const frozenVersion = resumeFlag && typeof journal?.version === 'string' ? journal.version : undefined;
  const releaseVersion = versionOfFacts(facts, mode, manifest, askedVersion, frozenVersion);
  const targetInfo = facts.targetInfo;
  const isRegistry = targetInfo?.kind === 'registry' || target === 'public' || target === 'team';
  const earlyCtx = { mode, dryRun, preflight, askedVersion, isRegistry, state, target, manifest, targetInfo, releaseVersion };
  const { early, earlyGit, version } = earlyOf(earlyCtx);
  const authorChange =
    mode === 'verify'
      ? undefined
      : explicitAuthor !== undefined
        ? 'author ← --author'
        : mode === 'refresh'
          ? undefined
          : authored.change;
  const authorApplied =
    mode !== 'verify' &&
    (explicitAuthor !== undefined || (mode !== 'refresh' && authored.author !== undefined));
  const baseAuthor = authorApplied
    ? { ...manifest, author: explicitAuthor ?? authored.author }
    : manifest;
  const labelsChange = mode === 'verify' || askedLabels.length === 0 ? undefined : `标签 ← ${askedLabels.join(' · ')}`;
  const categoryChange = mode === 'verify' || askedCategory === '' ? undefined : `分类 ← ${askedCategory}`;
  const changelogChange =
    (mode === 'publish' || mode === 'resume') &&
    changelogNote !== '' &&
    changelogProblemFor(facts.changelogText ?? '', releaseVersion) !== undefined
      ? `CHANGELOG ← ${releaseVersion}`
      : undefined;
  const rollbackManifest = cloneOf(baseAuthor);
  const tracking = mode === 'publish' || mode === 'resume' || mode === 'index-only';
  const resumeMatchesTree =
    resumeFlag &&
    frozenVersion !== undefined &&
    (indexOnly || journal?.run?.fingerprint === (facts.fingerprint ?? ''));
  const manifestCtx = { early, mode, isRegistry, baseAuthor, manifest, releaseVersion, targetInfo, facts, changelogChange, authorChange, target };
  const { finalManifest, marketManifest, registryChanges } = manifestOf(manifestCtx);
  const changes = changesOf({
    early,
    mode,
    isRegistry,
    registryChanges,
    explicitAuthor,
    labelsChange,
    categoryChange,
    authorChange,
    releaseVersion,
    manifest,
    changelogChange,
  });
  const steps = stepsOf({
    mode,
    target,
    workspaceOnly,
    verify,
    dryRun,
    preflight,
    early,
    earlyGit,
    authorApplied,
    tracking,
    indexOnly,
    writesIndex,
    indexPlan,
    resumeMatchesTree,
    releaseVersion,
    isRegistry,
  });
  return planOf({
    mode,
    target,
    version,
    publisher,
    authorChange,
    labels,
    category,
    tracking,
    resumeMatchesTree,
    indexOnly,
    workspaceOnly,
    finalManifest,
    marketManifest,
    rollbackManifest,
    changes,
    steps,
  });
}
