import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { DESIGN_FILE, readDesignRecord } from '../contract/design-record.mjs';
import { normalizePackPath } from '../support/pack-files.mjs';
import { CHANGELOG_FILE, changelogDate } from '@dsh-workbench/shared/host-internal/runtime';
import { acceptanceOfDesign, marketArtifactPath } from '@dsh-workbench/shared/host-internal/supply';
import { applyChangelog, changelogProblemOf } from './changelog.mjs';
import {
  advanceRun,
  artifactFingerprintOf,
  finishRun,
  interruptRun,
  readState,
  removeState,
  startRun,
  writeState,
} from './release-journal.mjs';
import {
  installOf,
  marketInstallOf,
  releaseSummaryOf,
  registryVerifiedSummaryOf,
  stateOf,
  verifiedSummaryOf,
} from './release-report.mjs';
import { NeedsUser, ReleaseError, ResumableError, tailOf } from './release-util.mjs';
import { checkLogin } from './release-target.mjs';
import {
  checkGitFiles,
  checkPublished,
  localFiles,
  packTarball,
  publishRegistry,
  verifyRegistry,
} from './release-publish.mjs';
import { runGate, runChecks } from './release-gate.mjs';
import {
  MarketIndexError,
  claimProblemText,
  identityOf,
  marketClaim,
  missingPublisherText,
  refreshMarketEntry,
  updateMarketIndex,
  verifyMarketArtifact,
} from '../market/market-index.mjs';

function writeManifest(root, manifest) {
  writeFileSync(join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

function gitPathsOf(info, files) {
  const prefix = info.packagePath === '.' ? '' : `${info.packagePath}/`;
  return [...new Set(files.map((one) => `${prefix}${normalizePackPath(one)}`))];
}

function writeStateKeepingRun(home, unit, value) {
  const existing = readState(home, unit);
  const valueRun = value !== null && typeof value === 'object' ? value.run : undefined;
  const run = valueRun ?? existing?.run;
  writeState(home, unit, run === undefined ? value : { ...value, run });
}

function checkedLocalFiles(exec, root, manifest) {
  const files = localFiles(exec, root);
  checkPublished(files, manifest);
  return files;
}

function manifestForVersion(manifest, version) {
  return version === manifest.version ? manifest : { ...manifest, files: undefined, exports: undefined };
}

function gitCommitOf(exec, info, version, capture, progress = {}, identity, files = []) {
  const add = exec('git', ['-C', info.toplevel, 'add', '-f', '--', ...gitPathsOf(info, files)], {
    capture,
    allowFailure: true,
  });
  if (add.status !== 0) throw new ReleaseError(`git add 失败：${tailOf(`${add.stdout}\n${add.stderr}`)}`);
  const who = [];
  if (identity !== undefined) {
    who.push('-c', `user.name=${identity.name}`);
    if (identity.email !== undefined) who.push('-c', `user.email=${identity.email}`);
  }
  const commit = exec(
    'git',
    ['-C', info.toplevel, ...who, 'commit', '-m', `chore(release): ${info.tagOf(version)}`],
    { capture, allowFailure: true },
  );
  if (commit.status !== 0) throw new ReleaseError(`git commit 失败：${tailOf(`${commit.stdout}\n${commit.stderr}`)}`);
  progress.committed = true;
  const tag = exec('git', ['-C', info.toplevel, 'tag', info.tagOf(version)], { capture, allowFailure: true });
  if (tag.status !== 0) throw new ReleaseError(`git tag 失败：${tailOf(`${tag.stdout}\n${tag.stderr}`)}`);
  const head = exec('git', ['-C', info.toplevel, 'rev-parse', 'HEAD'], { capture, allowFailure: true });
  if (head.status !== 0) throw new ReleaseError('无法读取刚提交的 commit');
  return head.stdout.trim();
}

function gitPushOf(exec, info, version, capture) {
  const branch = exec(
    'git',
    ['-C', info.toplevel, 'push', info.remote, `HEAD:refs/heads/${info.branch}`],
    { capture, allowFailure: true },
  );
  if (branch.status !== 0) {
    throw new NeedsUser('git-auth', '无法推送：远端没有授予该目录推送权限，或远端有新提交。请检查权限并同步后告知，随后将重新推送。', undefined, {
      target: 'git',
      remote: info.remote,
      tag: info.tagOf(version),
    });
  }
  const tag = exec('git', ['-C', info.toplevel, 'push', info.remote, `refs/tags/${info.tagOf(version)}`], {
    capture,
    allowFailure: true,
  });
  if (tag.status !== 0) {
    throw new NeedsUser('git-auth', '分支已推送，但 tag 未推送。请检查权限后告知，随后将补充推送。', undefined, {
      target: 'git',
      remote: info.remote,
      tag: info.tagOf(version),
    });
  }
}

function verifyGit(exec, info, version, manifest) {
  const commit = exec('git', ['-C', info.toplevel, 'rev-parse', `${info.tagOf(version)}^{commit}`], {
    capture: true,
    allowFailure: true,
  });
  if (commit.status !== 0) throw new ReleaseError(`已发布，但本地找不到 tag ${info.tagOf(version)}`);
  const tree = exec('git', ['-C', info.toplevel, 'ls-tree', '-r', '--name-only', info.tagOf(version)], {
    capture: true,
    allowFailure: true,
  });
  if (tree.status !== 0) throw new ReleaseError(`无法核对 tag ${info.tagOf(version)} 的内容`);
  const prefix = info.packagePath === '.' ? '' : `${info.packagePath}/`;
  const files = tree.stdout
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one !== '' && one.startsWith(prefix))
    .map((one) => one.slice(prefix.length));
  checkGitFiles(files, manifest);
  return { commit: commit.stdout.trim(), files };
}

async function assertClaimOf({ plan, exec, home, name, unit, publisher, target }) {
  let claim;
  try {
    claim = await marketClaim({ plan, exec, home, name, unit, publisher });
  } catch (error) {
    if (error instanceof MarketIndexError) {
      throw new NeedsUser(error.step ?? 'index-write', error.message, error.command, { target });
    }
    throw error;
  }
  if (claim.state === 'conflict' || claim.state === 'unit-taken' || claim.state === 'path-taken') {
    throw new ReleaseError(claimProblemText(name, claim, unit));
  }
}

function metadataOf(plan) {
  return {
    publisher: plan.publisher,
    ...(plan.labels.length === 0 ? {} : { labels: plan.labels }),
    ...(plan.category === '' ? {} : { category: plan.category }),
  };
}

function indexOptionsOf(context) {
  const { plan, root, unit, exec, home } = context;
  return {
    plan: context.indexPlan,
    root,
    unit,
    version: plan.version,
    metadata: plan.authorChange !== undefined,
    ...metadataOf(plan),
    exec,
    home,
    now: () => Date.now(),
  };
}

function prepareIndexOnlyVersion(context) {
  const { home, unit, plan, exec, root, info } = context;
  if (context.tracking) {
    advanceRun(home, unit, {
      phase: 'version',
      version: plan.version,
      fingerprint: artifactFingerprintOf(root, exec),
    });
  }
  writeStateKeepingRun(home, unit, stateOf(info, plan.manifest, plan.version, 'intent'));
}

async function claimStep(step, { exec, home, indexPlan, manifest, plan, unit }) {
  if (step.wrapError === true) {
    let claim;
    try {
      claim = await marketClaim({
        plan: indexPlan,
        exec,
        home,
        name: manifest.name,
        unit,
        publisher: plan.publisher,
      });
    } catch (error) {
      throw new ReleaseError(`刷新市场元数据失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (claim.state === 'conflict' || claim.state === 'unit-taken' || claim.state === 'path-taken') {
      throw new ReleaseError(`刷新市场元数据失败：${claimProblemText(manifest.name, claim, unit)}`);
    }
    return;
  }
  await assertClaimOf({
    plan: indexPlan,
    exec,
    home,
    name: manifest.name,
    unit,
    publisher: plan.publisher,
    target: plan.target,
  });
  return;
}

function changelogGateStep(step, { asked, plan, root }) {
  const version = plan.version;
  const gateVersion = step.version ?? version;
  const problem = changelogProblemOf(root, gateVersion);
  if (problem !== undefined && (asked.changelogNote ?? '') === '') {
    throw new NeedsUser('changelog', problem.reason, problem.command, {
      target: plan.target,
      version: gateVersion,
    });
  }
  return;
}

function journalStep(step, context) {
  const { exec, flags, home, indexPlan, journal, manifest, plan, root, unit } = context;
  if (context.fingerprint === undefined) context.fingerprint = artifactFingerprintOf(root, exec);
  const frozen =
    (flags.resume === true || flags.indexOnly === true) &&
    typeof journal?.version === 'string'
      ? journal.version
      : undefined;
  startRun(home, unit, {
    target: plan.target,
    name: manifest.name,
    resume: flags.resume === true,
    ...(frozen === undefined ? {} : { version: frozen }),
    fields: {
      fingerprint: context.fingerprint,
      ...(indexPlan === undefined
        ? {}
        : { indexPlan: { source: indexPlan.source, policy: indexPlan.policy } }),
    },
  });
  return;
}

function acceptanceGateStep(step, { plan, root }) {
  if (!existsSync(join(root, DESIGN_FILE))) {
    throw new NeedsUser('acceptance', '还没有 design.json。请先在真实卡片上逐条验证，再运行 design accept。', undefined, {
      target: plan.target,
    });
  }
  const record = readDesignRecord(root);
  if (!record.ok) {
    throw new NeedsUser('acceptance', `design.json 不是合法 JSON：${record.problem}。请修正后再发布。`, undefined, {
      target: plan.target,
    });
  }
  const acceptance = acceptanceOfDesign(record.value);
  if (acceptance.total === 0) {
    throw new NeedsUser('acceptance', '验收清单为空。请先在真实卡片上逐条验证，再运行 design accept。', undefined, {
      target: plan.target,
    });
  }
  if (acceptance.checked < acceptance.total) {
    throw new NeedsUser(
      'acceptance',
      `还有 ${acceptance.total - acceptance.checked} 条验收未勾选（${acceptance.checked}/${acceptance.total}）。请先在真实卡片上完成验证，确认无误后再发布。`,
      undefined,
      { target: plan.target },
    );
  }
  return;
}

function licenseGateStep(step, { licenseError }) {
  if (licenseError !== undefined) throw licenseError;
  return;
}

function loginGateStep(step, { exec, info }) {
  checkLogin(exec, info);
  return;
}

function preflightStep(step, context) {
  const { exec, manifest, root } = context;
  if (step.refresh === true) {
    context.preflight = { refresh: true };
    return;
  }
  const files = localFiles(exec, root);
  checkPublished(files, manifest);
  context.preflight = { files };
  return;
}

function writeChangelogStep(step, context) {
  const { asked, plan, root } = context;
  const version = plan.version;
  const changelog = applyChangelog(root, {
    version,
    kind: asked.changelogKind,
    note: asked.changelogNote,
    date: changelogDate(),
  });
  if (changelog === undefined) {
    const problem = changelogProblemOf(root, version);
    throw new NeedsUser(
      'changelog',
      problem?.reason ?? `${CHANGELOG_FILE} 中没有 ${String(version)} 的记录`,
      problem?.command,
      { target: plan.target, version },
    );
  }
  context.changelogReport = { version: changelog.version, action: changelog.action };
  return;
}

function gateStep(step, { exec, root, stageOptions }) {
  runGate(exec, root, stageOptions);
  return;
}

function checksStep(step, context) {
  const { exec, plan, root, stageOptions } = context;
  context.packFiles = checkedLocalFiles(exec, root, plan.manifest);
  if (step.runChecks === true) runChecks(exec, root, stageOptions);
  return;
}

function writeManifestStep(step, { early, exec, home, info, plan, root, tracking, unit }) {
  const version = plan.version;
  if (plan.mode === 'refresh' || early === true) {
    writeManifest(root, plan.manifest);
    return;
  }
  if (plan.target === 'market') {
    if (plan.workspaceOnly) {
      if (tracking) advanceRun(home, unit, { phase: 'version', version });
      writeManifest(root, plan.manifest);
      if (tracking) {
        advanceRun(home, unit, { phase: 'workspace', fingerprint: artifactFingerprintOf(root, exec) });
      }
    } else {
      writeManifest(root, plan.manifest);
    }
    return;
  }
  writeManifest(root, plan.manifest);
  if (tracking) {
    advanceRun(home, unit, {
      phase: 'version',
      version,
      fingerprint: artifactFingerprintOf(root, exec),
    });
  }
  writeStateKeepingRun(home, unit, stateOf(info, plan.manifest, version, 'intent'));
  return;
}

function publishStep(step, context) {
  const { exec, home, info, json, packFiles, plan, root, unit } = context;
  const version = plan.version;
  if (plan.target === 'tarball') {
    if (plan.mode === 'index-only') prepareIndexOnlyVersion(context);
    context.publishStarted = true;
    const file = packTarball(exec, info, version);
    context.packed = true;
    context.file = file;
    writeStateKeepingRun(home, unit, { ...stateOf(info, plan.manifest, version, 'published'), file });
    return;
  }
  if (plan.target === 'git') {
    if (step.pushOnly === true) {
      gitPushOf(exec, info, version, json);
      return;
    }
    if (plan.mode === 'index-only') prepareIndexOnlyVersion(context);
    context.publishStarted = true;
    const progress = { committed: false };
    context.gitProgress = progress;
    const commit = gitCommitOf(
      exec,
      info,
      version,
      json,
      progress,
      identityOf(plan.manifest),
      packFiles ?? [],
    );
    writeStateKeepingRun(home, unit, { ...stateOf(info, plan.manifest, version, 'committed'), commit });
    gitPushOf(exec, info, version, json);
    return;
  }
  if (plan.mode === 'index-only') prepareIndexOnlyVersion(context);
  context.publishStarted = true;
  publishRegistry(exec, root, info, plan.manifest, version);
  context.published = true;
  return;
}

async function verifyStep(step, context) {
  const { early, exec, home, indexPlan, manifest, plan, root, tracking, unit } = context;
  const version = plan.version;
  const info = context.info;
  if (plan.mode === 'verify') {
    const state = context.state;
    if (plan.target === 'market') {
      if (indexPlan === undefined) throw new ReleaseError('没有可写的 git 模块来源，无法核对本次产物');
      const commit = typeof state?.commit === 'string' ? state.commit : '';
      if (commit === '') throw new ReleaseError('没有记录上次发布的 commit —— 请先正常发布一次再核对');
      let checked;
      try {
        checked = await verifyMarketArtifact({
          plan: indexPlan,
          exec,
          home,
          name: manifest.name,
          path: typeof state?.path === 'string' ? state.path : undefined,
          commit,
        });
      } catch (error) {
        throw new ReleaseError(error instanceof Error ? error.message : String(error));
      }
      checkPublished(checked.files, manifestForVersion(manifest, version));
      context.verifySummary = verifiedSummaryOf(plan.target, manifest, version, {
        files: checked.files,
        market: {
          kind: 'git',
          url: indexPlan.source.url,
          branch: state?.branch,
          commit,
          path: checked.path,
          entry: `${manifest.name}@${version}`,
          updated: true,
        },
        changes: [],
        install: marketInstallOf(indexPlan.source.url, commit, checked.path),
      });
      writeState(home, unit, { ...state, status: 'verified' });
      return;
    }
    if (info?.kind === 'registry') {
      const files = verifyRegistry(exec, info, manifest.name, version, manifestForVersion(manifest, version));
      context.verifySummary = registryVerifiedSummaryOf({ target: plan.target, manifest, version, info, files, changes: [] });
      writeState(home, unit, { ...stateOf(info, manifest, version, 'verified') });
      return;
    }
    if (plan.target === 'tarball') {
      const file = state?.file ?? info.fileOf(version);
      if (!existsSync(file)) throw new ReleaseError(`找不到安装包 ${file}`);
      context.verifySummary = verifiedSummaryOf(plan.target, manifest, version, {
        file,
        files: [],
        changes: [],
        install: installOf(info, manifest.name, version),
      });
      writeState(home, unit, { ...stateOf(info, manifest, version, 'verified') });
      return;
    }
    const checked = verifyGit(exec, info, version, manifest);
    context.verifySummary = verifiedSummaryOf(plan.target, manifest, version, {
      files: checked.files,
      git: { url: info.url, tag: info.tagOf(version), commit: checked.commit },
      changes: [],
      install: installOf(info, manifest.name, version),
    });
    writeState(home, unit, { ...stateOf(info, manifest, version, 'verified') });
    return;
  }
  if (plan.target === 'tarball') {
    context.packedFiles = checkedLocalFiles(exec, root, plan.manifest);
    writeStateKeepingRun(home, unit, { ...stateOf(info, plan.manifest, version, 'verified'), file: context.file });
    if (tracking) finishRun(home, unit, { version });
    return;
  }
  if (plan.target === 'git') {
    if (early === true) {
      context.gitChecked = verifyGit(exec, info, version, plan.manifest);
      writeState(home, unit, { ...stateOf(info, plan.manifest, version, 'verified'), commit: context.gitChecked.commit });
      if (tracking) finishRun(home, unit, { version });
      return;
    }
    if (plan.mode === 'index-only') {
      prepareIndexOnlyVersion(context);
      context.gitChecked = verifyGit(exec, info, version, plan.manifest);
      return;
    }
    const checked = verifyGit(exec, info, version, plan.manifest);
    context.gitChecked = checked;
    writeStateKeepingRun(home, unit, { ...stateOf(info, plan.manifest, version, 'verified'), commit: checked.commit });
    if (!plan.workspaceOnly && tracking) finishRun(home, unit, { version });
    return;
  }
  const files = verifyRegistry(exec, info, manifest.name, version, plan.manifest);
  context.verifiedFiles = files;
  writeState(home, unit, stateOf(info, plan.manifest, version, 'verified'));
  if (tracking) finishRun(home, unit, { version });
  return;
}

async function indexStep(step, context) {
  const { gitChecked, home, info, journal, packFiles, plan, tracking, unit } = context;
  if (plan.target === 'market') {
    if (tracking) advanceRun(home, unit, { phase: 'version', version: plan.version });
    const index = await updateMarketIndex({
      ...indexOptionsOf(context),
      manifest: plan.marketManifest,
      files: packFiles ?? [],
      publish: {},
      ...(journal?.run === undefined ? {} : { resume: journal.run }),
      ...(tracking ? { onStep: (patch) => advanceRun(home, unit, patch) } : {}),
    });
    if (index.updated !== true || index.commit === undefined || index.commit === '') {
      if (index.code === 'market-owner') {
        if (tracking) {
          interruptRun(home, unit, {
            class: 'human',
            code: 'market-owner',
            text: index.reason ?? missingPublisherText(),
            phase: index.phase ?? 'claim',
          });
        }
        throw new ReleaseError(index.reason ?? missingPublisherText());
      }
      const failure = {
        class: index.code === 'git-market-protected' ? 'human' : 'transient',
        code: index.code ?? 'index-write',
        text: index.reason ?? '未获取到产物 commit',
        phase: index.phase ?? 'index',
      };
      if (tracking) interruptRun(home, unit, failure);
      throw new ResumableError(`发布在第 ${String(index.phase ?? 'index')} 步中断：${failure.text}`, {
        unit,
        target: plan.target,
        version: plan.version,
        phase: index.phase ?? 'index',
        ...(index.branch === undefined ? {} : { branch: index.branch }),
      });
    }
    context.index = index;
    return;
  }
  const publish =
    plan.target === 'git'
      ? { git: { url: info.url, commit: gitChecked.commit, path: info.packagePath } }
      : { registry: info.registry };
  context.index = await updateMarketIndex({
    ...indexOptionsOf(context),
    manifest: plan.manifest,
    publish,
  });
  return;
}

async function refreshStep(step, context) {
  const { exec, home, indexPlan, plan } = context;
  const result = await refreshMarketEntry({
    plan: indexPlan,
    exec,
    home,
    manifest: plan.marketManifest,
    ...metadataOf(plan),
  });
  if (result.updated !== true && result.reason !== undefined) {
    throw new ReleaseError(`刷新市场元数据失败：${result.reason}`);
  }
  context.refresh = result;
  return;
}

function finishStep(step, context) {
  const { early, gitChecked, home, index, info, plan, tracking, unit } = context;
  const version = plan.version;
  if (plan.mode !== 'verify') {
    if (plan.target === 'market' && index !== undefined) {
      const path = index.path ?? marketArtifactPath(plan.manifest.name);
      const journalNow = tracking ? readState(home, unit)?.run : undefined;
      writeStateKeepingRun(home, unit, {
        target: 'market',
        name: plan.manifest.name,
        version,
        status: 'verified',
        at: new Date().toISOString(),
        url: index.url,
        branch: index.branch,
        commit: index.commit,
        path,
        ...(tracking
          ? {
              run: {
                ...(journalNow ?? {}),
                state: 'done',
                phase: 'done',
                updatedAt: new Date().toISOString(),
              },
            }
          : {}),
      });
    }
    if (plan.mode === 'index-only' && plan.target === 'git' && early !== true) {
      const state = readState(home, unit);
      writeStateKeepingRun(home, unit, {
        ...stateOf(info, plan.manifest, version, 'verified'),
        commit: gitChecked.commit,
        ...(tracking
          ? {
              run: {
                ...(state?.run ?? {}),
                state: 'done',
                phase: 'done',
                updatedAt: new Date().toISOString(),
              },
            }
          : {}),
      });
    }
  }
  context.summary = releaseSummaryOf(context);
  return;
}

function rollbackPublish(context, error) {
  const { plan, home, unit, info } = context;
  if (info?.kind === 'registry') {
    if (context.publishStarted !== true) return;
    if (context.published === true) {
      writeStateKeepingRun(home, unit, stateOf(info, plan.manifest, plan.version, 'published'));
      return;
    }
    if (error instanceof NeedsUser && error.step === 'otp') return;
    rollbackFailureOf(context, error, 'registry', plan.mode !== 'index-only');
    return;
  }
  if (plan.target === 'tarball') {
    if (context.publishStarted !== true || context.packed === true) return;
    rollbackFailureOf(context, error, 'tarball', plan.mode !== 'index-only');
    return;
  }
  if (plan.target === 'git') {
    if (context.publishStarted !== true || context.gitProgress?.committed === true) return;
    rollbackFailureOf(context, error, 'git', true);
    return;
  }
}

function rollbackFailureOf(context, error, code, manifest) {
  const { plan, home, unit, root } = context;
  if (manifest) writeManifest(root, plan.rollbackManifest);
  if (context.tracking) {
    interruptRun(home, unit, { code, text: String(error?.message ?? error) });
  } else {
    removeState(home, unit);
  }
}

export const RELEASE_STEP_RUNNERS = {
  claim: { run: claimStep },
  changelogGate: { run: changelogGateStep },
  journal: { run: journalStep },
  acceptanceGate: { run: acceptanceGateStep },
  licenseGate: { run: licenseGateStep },
  loginGate: { run: loginGateStep },
  preflight: { run: preflightStep },
  writeChangelog: { run: writeChangelogStep },
  gate: { run: gateStep },
  checks: { run: checksStep },
  writeManifest: { run: writeManifestStep },
  publish: { run: publishStep, rollback: rollbackPublish },
  verify: { run: verifyStep },
  index: { run: indexStep },
  refresh: { run: refreshStep },
  finish: { run: finishStep },
};
