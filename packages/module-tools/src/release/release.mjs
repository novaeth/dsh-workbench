import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DESIGN_FILE } from '../contract/design-record.mjs';
import { cardTitleFromMessages } from '../support/messages.mjs';
import { OptionError, parseOptions } from '../support/options.mjs';
import { artifactFingerprintOf, readState, resumableState } from './release-journal.mjs';
import { emit } from './release-report.mjs';
import { authorChangeOf } from './release-changelog.mjs';
import { CHANGELOG_KINDS } from '@dsh-workbench/shared/host-internal/runtime';
import { RELEASE_CONTRACT } from '@dsh-workbench/shared/host-internal/unit';
import { readChangelogText } from './changelog.mjs';
import {
  RELEASE_EXIT_NEEDS_USER,
  RELEASE_EXIT_RESUMABLE,
  needsUserOutcomeOf,
} from '@dsh-workbench/shared/contract/protocol/release-outcome';
import { prepareCleanBuild } from './clean.mjs';
import { NeedsUser, ReleaseError, ResumableError, defaultExec, dshHomeOf } from './release-util.mjs';
import { TARGETS, configuredRegistryOf, licenseOf, repositoryOf, targetInfoOf } from './release-target.mjs';
import { registryExists } from './release-publish.mjs';
import { MarketIndexError, marketPublishedVersions, resolveIndexPlan } from '../market/market-index.mjs';
import { releasePlanOf, releaseTargetOf } from './release-plan.mjs';
import { RELEASE_STEP_RUNNERS } from './release-step-runners.mjs';
import { runGate, runChecks } from './release-gate.mjs';

export { NeedsUser, ReleaseError, ResumableError };
export { cardTitleFromMessages };

const RELEASE_OPTIONS = {
  values: [
    '--target',
    '--version',
    '--registry',
    '--access',
    '--npmrc',
    '--license',
    '--out',
    '--author',
    '--category',
    '--changelog-note',
    '--changelog-type',
    '--index',
    '--index-source',
    '--index-ref',
    '--index-path',
    '--index-policy',
  ],
  repeatable: ['--label'],
  optional: ['--git'],
};

function parseReleaseOptions(args) {
  try {
    return parseOptions(args, RELEASE_OPTIONS);
  } catch (error) {
    if (error instanceof OptionError) throw new ReleaseError(error.message, 2);
    throw error;
  }
}


function readManifest(root) {
  const file = join(root, 'package.json');
  if (!existsSync(file)) throw new ReleaseError(`${root} 中没有 package.json —— 该目录不是包目录`, 2);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new ReleaseError('package.json 不是合法 JSON');
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new ReleaseError('package.json 不是对象');
  }
  return manifest;
}

export async function runRelease({
  root,
  args = [],
  exec = defaultExec,
  home = dshHomeOf(),
  out = console.log,
  err = console.error,
  options,
} = {}) {
  const parsed = options ?? parseReleaseOptions(args);
  const [json, dryRun, verify, workspaceOnly, indexOnly, preflight, gate, contract] = [
    '--json',
    '--dry-run',
    '--verify',
    '--workspace-only',
    '--index-only',
    '--preflight',
    '--gate',
    '--contract',
  ].map((flag) => parsed.has(flag));
  if (contract) {
    const payload = {
      contract: RELEASE_CONTRACT.current,
      gate: true,
      argvOnly: true,
      verifyFirst: true,
    };
    out(JSON.stringify(payload));
    return payload;
  }
  if (workspaceOnly && indexOnly) throw new ReleaseError('--workspace-only 与 --index-only 不能同时使用');
  if (preflight && (verify || dryRun || workspaceOnly || indexOnly)) {
    throw new ReleaseError('--preflight 只做发布前检查：不能和 --verify / --dry-run / --workspace-only / --index-only 一起使用');
  }
  const askedAuthor = parsed.value('--author');
  const explicitAuthor = askedAuthor === undefined ? undefined : askedAuthor.trim();
  if (askedAuthor !== undefined && (explicitAuthor === '' || /[\r\n]/u.test(explicitAuthor))) {
    throw new ReleaseError('--author 仅接受一行署名：姓名，或 姓名 <邮箱>');
  }
  const changelogNote = (parsed.value('--changelog-note') ?? '').trim();
  const changelogKind = (parsed.value('--changelog-type') ?? 'changed').trim();
  if (!CHANGELOG_KINDS.includes(changelogKind)) {
    throw new ReleaseError(`--changelog-type 仅接受 ${CHANGELOG_KINDS.join(' / ')}（收到「${changelogKind}」）`);
  }
  const askedLabels = [...new Set(parsed.values('--label').map((one) => String(one).trim()))];
  if (askedLabels.some((one) => one === '' || /[\r\n]/u.test(one))) {
    throw new ReleaseError('--label 仅接受一行短词，且不能为空');
  }
  if (askedLabels.length > 2) throw new ReleaseError('--label 最多两个 —— 一个模块的标签是 1–2 个短词');
  const askedCategory = (parsed.value('--category') ?? '').trim();
  if (askedCategory !== '' && /[\r\n]/u.test(askedCategory)) {
    throw new ReleaseError('--category 仅接受一个短词，且不能换行');
  }
  const manifest = readManifest(root);
  const unit = manifest?.dsh?.workbench?.unit;
  if (typeof unit !== 'string' || unit === '') throw new ReleaseError('该包不是 wb 模块包（没有 dsh.workbench.unit）');
  if (typeof manifest.name !== 'string' || manifest.name === '') throw new ReleaseError('package.json 中没有 name');
  if (typeof manifest.version !== 'string' || manifest.version === '') {
    throw new ReleaseError('package.json 中没有 version');
  }
  if (gate) {
    const stray = parsed.flags.filter((one) => !['--gate', '--cwd', '--json'].includes(one));
    if (stray.length > 0) {
      throw new ReleaseError(`--gate 只跑门禁：只接受 --cwd / --json（收到 ${stray.join(' ')}）`, 2);
    }
    if (!existsSync(join(root, DESIGN_FILE))) {
      throw new ReleaseError('没有 design.json：门禁固定六项，缺一项不能算通过', 2);
    }
    const clean = prepareCleanBuild(root);
    let skipped;
    try {
      skipped = runGate(exec, root, { cwd: root, capture: true, err });
      runChecks(exec, root, { cwd: root, capture: true, err });
      clean.done();
    } catch (error) {
      clean.restore();
      const reason = error instanceof Error ? error.message : String(error);
      if (json) out(JSON.stringify({ ok: false, gate: true, name: manifest.name, unit, reason }));
      throw new ReleaseError(reason, 1);
    }
    if (skipped !== undefined && skipped.length > 0 && !json) {
      out(`这台机器上没有单独安装 node / pnpm：${skipped.join(' / ')} 跳过，其余步骤已通过。`);
    }
    const summary = {
      ok: true,
      gate: true,
      name: manifest.name,
      unit,
      version: manifest.version,
      ...(skipped === undefined || skipped.length === 0 ? {} : { skipped }),
    };
    if (json) out(JSON.stringify(summary));
    return summary;
  }
  const earlyState = readState(home, unit);
  const resumeNow = parsed.has('--resume') || indexOnly;
  const journal = indexOnly ? readState(home, unit) : parsed.has('--resume') ? resumableState(home, unit) : undefined;
  if (indexOnly && (journal === undefined || journal.run === undefined)) {
    throw new ReleaseError('没有可继续运行的发布记录 —— 请先正常发布一次');
  }
  if (resumeNow && !indexOnly && journal === undefined) {
    throw new ReleaseError('没有可继续运行的发布记录 —— 去掉 --resume 后正常发布一次');
  }
  const askedTarget = parsed.value('--target');
  const stateTarget =
    verify && askedTarget === undefined && TARGETS.includes(earlyState?.target) ? earlyState.target : undefined;
  const resumeTarget = resumeNow && askedTarget === undefined ? journal?.target : undefined;
  const needPlan = !verify || stateTarget === 'market' || askedTarget === 'market';
  let indexPlan;
  if (indexOnly) {
    indexPlan = journal?.run?.indexPlan;
  } else if (needPlan) {
    try {
      indexPlan = resolveIndexPlan({ options: parsed, home, exec });
    } catch (error) {
      if (error instanceof MarketIndexError) {
        throw new NeedsUser(error.step ?? 'index-write', error.message, error.command, {
          target: askedTarget ?? 'market',
        });
      }
      throw error;
    }
  }
  if (resumeNow && indexPlan === undefined && journal?.run?.indexPlan !== undefined) {
    indexPlan = journal.run.indexPlan;
  }
  const targetFlags = {
    public: parsed.has('--public'),
    git: parsed.has('--git'),
    out: parsed.value('--out'),
    registry: parsed.value('--registry'),
  };
  const registryConfigured = configuredRegistryOf(root, manifest);
  let target;
  if (indexOnly) {
    if (typeof journal?.target !== 'string') throw new ReleaseError('发布记录中没有出口 —— 请重新发布一次');
    target = journal.target;
  } else {
    target =
      resumeTarget ??
      stateTarget ??
      releaseTargetOf({
        manifest,
        asked: askedTarget,
        flags: targetFlags,
        indexPlan,
        registryConfigured,
      });
  }
  const flags = {
    target: askedTarget,
    version: parsed.value('--version'),
    author: explicitAuthor,
    category: askedCategory,
    labels: askedLabels,
    changelogNote,
    changelogKind,
    verify,
    dryRun,
    workspaceOnly,
    indexOnly,
    preflight,
    refresh: parsed.has('--refresh'),
    resume: parsed.has('--resume'),
    yes: parsed.has('--yes'),
    json,
    ...targetFlags,
  };
  const asked = {
    target: askedTarget,
    version: parsed.value('--version'),
    author: explicitAuthor,
    category: askedCategory,
    labels: askedLabels,
    changelogNote,
    changelogKind,
  };
  let facts;
  let licenseError;
  let prePlanFingerprintValue;
  if (target === 'local') {
    facts = { manifest, flags, asked, state: earlyState, journal, indexPlan, registryConfigured };
  } else {
    const targetInfo =
      target === 'market'
        ? indexPlan === undefined
          ? undefined
          : { target: 'market', kind: 'market', url: indexPlan.source.url }
        : targetInfoOf(root, manifest, parsed, home, exec, target, earlyState?.registry);
    let license;
    if (targetInfo?.kind === 'registry') {
      try {
        license = licenseOf(root, manifest, target, parsed);
      } catch (error) {
        if (error instanceof NeedsUser) licenseError = error;
        else throw error;
      }
    }
    const repository = targetInfo?.kind === 'registry' ? repositoryOf(root, exec) : undefined;
    const authored = authorChangeOf(root, manifest, exec);
    const cardTitle = target === 'market' ? cardTitleFromMessages(root, unit) : undefined;
    const frozenNow = resumeNow && typeof journal?.version === 'string' ? journal.version : undefined;
    const needsPublished =
      indexPlan !== undefined &&
      !verify &&
      target !== 'local' &&
      parsed.has('--refresh') === false &&
      !indexOnly &&
      frozenNow === undefined;
    const published = needsPublished
      ? marketPublishedVersions({ plan: indexPlan, exec, home, name: manifest.name })
      : [];
    const versionExists =
      targetInfo === undefined
        ? () => false
        : targetInfo.kind === 'tarball' || targetInfo.kind === 'git'
          ? targetInfo.exists
          : targetInfo.kind === 'registry'
            ? (one) => registryExists(exec, targetInfo, manifest.name, one)
            : () => false;
    const prePlanFingerprint =
      resumeNow &&
      !indexOnly &&
      frozenNow !== undefined &&
      !verify &&
      parsed.has('--refresh') === false;
    const fingerprint = prePlanFingerprint ? artifactFingerprintOf(root, exec) : '';
    prePlanFingerprintValue = prePlanFingerprint;
    facts = {
      manifest,
      flags,
      asked,
      state: earlyState,
      journal,
      indexPlan,
      targetInfo,
      authored,
      license,
      repository,
      cardTitle,
      published,
      versionExists,
      fingerprint,
      changelogText: readChangelogText(root),
      registryConfigured,
    };
  }
  const plan = releasePlanOf(facts);
  const context = {
    root,
    exec,
    home,
    unit,
    manifest,
    flags,
    asked,
    state: earlyState,
    journal,
    indexPlan,
    info: facts.targetInfo,
    plan,
    json,
    licenseError,
    stageOptions: { cwd: root, capture: json, err },
    tracking: plan.tracking,
    early: plan.steps.some((one) => one.early === true),
    fingerprint: prePlanFingerprintValue ? facts.fingerprint : undefined,
  };
  const needsConfirm =
    (plan.mode === 'publish' || plan.mode === 'resume' || plan.mode === 'index-only') &&
    context.early !== true;
  const skipConfirm = new Set(['claim', 'changelogGate', 'journal']);
  try {
    for (const step of plan.steps) {
      if (needsConfirm && parsed.has('--yes') === false && skipConfirm.has(step.kind) === false) {
        throw new ReleaseError('尚未发布：确认后添加 --yes 执行实际发布；仅需预览请添加 --dry-run');
      }
      const runner = RELEASE_STEP_RUNNERS[step.kind];
      if (runner === undefined) throw new ReleaseError(`未知的发布步骤：${String(step.kind)}`);
      runner.run(step, context);
    }
  } catch (error) {
    RELEASE_STEP_RUNNERS.publish.rollback(context, error);
    throw error;
  }
  if (context.summary === undefined) throw new ReleaseError('发布计划没有给出结果');
  emit(out, json, context.summary);
  return context.summary;
}

export async function release({ root, args = [] }) {
  let options;
  try {
    options = parseReleaseOptions(args);
  } catch (error) {
    if (error instanceof ReleaseError) {
      console.error(`✖ ${error.message}`);
      process.exit(error.code);
    }
    throw error;
  }
  try {
    return await runRelease({ root, args, options });
  } catch (error) {
    if (error instanceof NeedsUser) {
      if (options.has('--json')) {
        process.stdout.write(`${JSON.stringify(needsUserOutcomeOf(error.toJSON(), error.extra.target))}\n`);
      } else {
        console.error(error.text);
      }
      process.exit(RELEASE_EXIT_NEEDS_USER);
    }
    if (error instanceof ResumableError) {
      if (options.has('--json')) {
        process.stdout.write(`${JSON.stringify(error.toJSON())}\n`);
      } else {
        console.error(`✖ ${error.message}`);
        console.error('  该中断可以继续：添加 --resume 再次运行。');
      }
      process.exit(RELEASE_EXIT_RESUMABLE);
    }
    if (error instanceof ReleaseError) {
      console.error(`✖ ${error.message}`);
      process.exit(error.code);
    }
    throw error;
  }
}
