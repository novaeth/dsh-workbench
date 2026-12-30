import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';

import { DESIGN_FILE, acceptanceOf } from '../contract/design.mjs';
import { cardTitleFromMessages } from '../support/messages.mjs';
import { isWorkbenchModule, normalizePackPath } from '../support/pack-files.mjs';
import { OptionError, parseOptions } from '../support/options.mjs';
import { canRunModuleScripts } from '../support/user-toolchain.mjs';
import {
  advanceRun,
  artifactFingerprintOf,
  finishRun,
  interruptRun,
  readState,
  removeState,
  resumableState,
  startRun,
  writeState,
} from './release-journal.mjs';
import { emit, installOf, marketInstallOf, releaseSummaryOf, registryVerifiedSummaryOf, stateOf, verifiedSummaryOf } from './release-report.mjs';
import { authorChangeOf } from './release-changelog.mjs';
import { CHANGELOG_FILE, CHANGELOG_KINDS, changelogDate } from '@dsh-workbench/shared/host-internal/runtime';
import { marketArtifactPath } from '@dsh-workbench/shared/host-internal/supply';
import { RELEASE_CONTRACT } from '@dsh-workbench/shared/host-internal/unit';
import { applyChangelog, changelogProblemOf, readChangelogText } from './changelog.mjs';
import { prepareCleanBuild } from './clean.mjs';
import { packageManagerOf } from './pm.mjs';
import { scriptFailureText } from './script-failure.mjs';
import {
  NeedsUser,
  ReleaseError,
  ResumableError,
  defaultExec,
  dshHomeOf,
  tailOf,
} from './release-util.mjs';
import {
  TARGETS,
  checkLogin,
  configuredRegistryOf,
  licenseOf,
  repositoryOf,
  targetInfoOf,
} from './release-target.mjs';
import {
  checkGitFiles,
  checkPublished,
  localFiles,
  packTarball,
  publishRegistry,
  registryExists,
  verifyRegistry,
} from './release-publish.mjs';
import {
  MarketIndexError,
  claimProblemText,
  identityOf,
  marketClaim,
  marketPublishedVersions,
  missingPublisherText,
  refreshMarketEntry,
  resolveIndexPlan,
  updateMarketIndex,
  verifyMarketArtifact,
} from '../market/market-index.mjs';
import { releasePlanOf, releaseTargetOf } from './release-plan.mjs';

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

const CLI = fileURLToPath(new URL('../../bin/dsh-wb-module.mjs', import.meta.url));
const SCRIPTS = ['typecheck', 'test', 'selfcheck'];
const OPTIONAL_SCRIPTS = new Set(['typecheck', 'test', 'selfcheck']);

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

function writeManifest(root, manifest) {
  writeFileSync(join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

function stage(exec, command, argv, { cwd, capture, err, label }) {
  const result = exec(command, argv, { cwd, capture, allowFailure: true });
  if (result.status === 0) return result;
  if (capture) {
    const text = `${result.stdout}\n${result.stderr}`.trim();
    if (text !== '') err(text.split('\n').slice(-30).join('\n'));
  }
  throw new ReleaseError(`${label} 失败 —— 请先修复错误，不要发布`);
}

function runCliStage(exec, root, argv, options) {
  return stage(exec, process.execPath, [CLI, ...argv, '--cwd', root], {
    ...options,
    label: `dsh-wb-module ${argv.join(' ')}`,
  });
}

function runScriptStage(exec, root, script, options) {
  const pm = packageManagerOf(root);
  const result = exec(pm, ['run', script], { cwd: root, capture: options.capture, allowFailure: true });
  if (result.status === 0) return result;
  if (options.capture) {
    const text = `${result.stdout}\n${result.stderr}`.trim();
    if (text !== '') options.err(text.split('\n').slice(-30).join('\n'));
  }
  throw new ReleaseError(
    scriptFailureText({
      pm,
      script,
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      captured: options.capture === true,
      node: { version: process.version, path: process.execPath },
      ...(options.engineProblem === undefined ? {} : { engineProblem: options.engineProblem }),
    }),
  );
}

function engineProblemOf(root) {
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const engines = manifest === null || typeof manifest !== 'object' ? undefined : manifest.engines;
    const range = engines !== null && typeof engines === 'object' ? engines.node : undefined;
    if (typeof range !== 'string' || range.trim() === '') return undefined;
    return semver.satisfies(process.version, range)
      ? undefined
      : `仓库要求 node ${range}，这次用的是 ${process.version}（工作台自带）`;
  } catch {
    return undefined;
  }
}

function runGate(exec, root, options) {
  const engineProblem = engineProblemOf(root);
  runCliStage(exec, root, ['build', '--no-push'], options);
  const skipped = [];
  const tools = canRunModuleScripts();
  for (const script of SCRIPTS) {
    if (!tools && OPTIONAL_SCRIPTS.has(script)) {
      skipped.push(script);
      continue;
    }
    runScriptStage(exec, root, script, { ...options, engineProblem });
  }
  return skipped;
}

function runChecks(exec, root, options) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const name = typeof manifest.name === 'string' ? manifest.name : '';
  const isModule = isWorkbenchModule(manifest);
  runCliStage(exec, root, isModule && name !== '' ? ['check', '--package', name] : ['check'], options);
  if (existsSync(join(root, DESIGN_FILE))) runCliStage(exec, root, ['design', 'check'], options);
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

function assertClaimOf({ plan, exec, home, name, unit, publisher, target }) {
  let claim;
  try {
    claim = marketClaim({ plan, exec, home, name, unit, publisher });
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

function executeStep(step, context) {
  const { root, exec, home, unit, manifest, plan, asked } = context;
  const version = plan.version;
  if (step.kind === 'claim') {
    if (step.wrapError === true) {
      let claim;
      try {
        claim = marketClaim({
          plan: context.indexPlan,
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
    assertClaimOf({
      plan: context.indexPlan,
      exec,
      home,
      name: manifest.name,
      unit,
      publisher: plan.publisher,
      target: plan.target,
    });
    return;
  }
  if (step.kind === 'changelogGate') {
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
  if (step.kind === 'journal') {
    if (context.fingerprint === undefined) context.fingerprint = artifactFingerprintOf(root, exec);
    const frozen =
      (context.flags.resume === true || context.flags.indexOnly === true) &&
      typeof context.journal?.version === 'string'
        ? context.journal.version
        : undefined;
    startRun(home, unit, {
      target: plan.target,
      name: manifest.name,
      resume: context.flags.resume === true,
      ...(frozen === undefined ? {} : { version: frozen }),
      fields: {
        fingerprint: context.fingerprint,
        ...(context.indexPlan === undefined
          ? {}
          : { indexPlan: { source: context.indexPlan.source, policy: context.indexPlan.policy } }),
      },
    });
    return;
  }
  if (step.kind === 'acceptanceGate') {
    if (!existsSync(join(root, DESIGN_FILE))) {
      throw new NeedsUser('acceptance', '还没有 design.json。请先在真实卡片上逐条验证，再运行 design accept。', undefined, {
        target: plan.target,
      });
    }
    const acceptance = acceptanceOf(root);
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
  if (step.kind === 'licenseGate') {
    if (context.licenseError !== undefined) throw context.licenseError;
    return;
  }
  if (step.kind === 'loginGate') {
    checkLogin(exec, context.info);
    return;
  }
  if (step.kind === 'preflight') {
    if (step.refresh === true) {
      context.preflight = { refresh: true };
      return;
    }
    const files = localFiles(exec, root);
    checkPublished(files, manifest);
    context.preflight = { files };
    return;
  }
  if (step.kind === 'writeChangelog') {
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
  if (step.kind === 'gate') {
    runGate(exec, root, context.stageOptions);
    return;
  }
  if (step.kind === 'checks') {
    context.packFiles = checkedLocalFiles(exec, root, plan.manifest);
    if (step.runChecks === true) runChecks(exec, root, context.stageOptions);
    return;
  }
  if (step.kind === 'writeManifest') {
    if (plan.mode === 'refresh' || context.early === true) {
      writeManifest(root, plan.manifest);
      return;
    }
    if (plan.target === 'market') {
      if (plan.workspaceOnly) {
        if (context.tracking) advanceRun(home, unit, { phase: 'version', version });
        writeManifest(root, plan.manifest);
        if (context.tracking) {
          advanceRun(home, unit, { phase: 'workspace', fingerprint: artifactFingerprintOf(root, exec) });
        }
      } else {
        writeManifest(root, plan.manifest);
      }
      return;
    }
    writeManifest(root, plan.manifest);
    if (context.tracking) {
      advanceRun(home, unit, {
        phase: 'version',
        version,
        fingerprint: artifactFingerprintOf(root, exec),
      });
    }
    writeStateKeepingRun(home, unit, stateOf(context.info, plan.manifest, version, 'intent'));
    return;
  }
  if (step.kind === 'publish') {
    if (plan.target === 'tarball') {
      if (plan.mode === 'index-only') prepareIndexOnlyVersion(context);
      context.publishStarted = true;
      const file = packTarball(exec, context.info, version);
      context.packed = true;
      context.file = file;
      writeStateKeepingRun(home, unit, { ...stateOf(context.info, plan.manifest, version, 'published'), file });
      return;
    }
    if (plan.target === 'git') {
      if (step.pushOnly === true) {
        gitPushOf(exec, context.info, version, context.json);
        return;
      }
      if (plan.mode === 'index-only') prepareIndexOnlyVersion(context);
      context.publishStarted = true;
      const progress = { committed: false };
      context.gitProgress = progress;
      const commit = gitCommitOf(
        exec,
        context.info,
        version,
        context.json,
        progress,
        identityOf(plan.manifest),
        context.packFiles ?? [],
      );
      writeStateKeepingRun(home, unit, { ...stateOf(context.info, plan.manifest, version, 'committed'), commit });
      gitPushOf(exec, context.info, version, context.json);
      return;
    }
    if (plan.mode === 'index-only') prepareIndexOnlyVersion(context);
    context.publishStarted = true;
    publishRegistry(exec, root, context.info, plan.manifest, version);
    context.published = true;
    return;
  }
  if (step.kind === 'verify') {
    const info = context.info;
    if (plan.mode === 'verify') {
      const state = context.state;
      if (plan.target === 'market') {
        if (context.indexPlan === undefined) throw new ReleaseError('没有可写的 git 模块来源，无法核对本次产物');
        const commit = typeof state?.commit === 'string' ? state.commit : '';
        if (commit === '') throw new ReleaseError('没有记录上次发布的 commit —— 请先正常发布一次再核对');
        let checked;
        try {
          checked = verifyMarketArtifact({
            plan: context.indexPlan,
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
            url: context.indexPlan.source.url,
            branch: state?.branch,
            commit,
            path: checked.path,
            entry: `${manifest.name}@${version}`,
            updated: true,
          },
          changes: [],
          install: marketInstallOf(context.indexPlan.source.url, commit, checked.path),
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
      const packedFiles = checkedLocalFiles(exec, root, plan.manifest);
      context.packedFiles = packedFiles;
      writeStateKeepingRun(home, unit, { ...stateOf(info, plan.manifest, version, 'verified'), file: context.file });
      if (context.tracking) finishRun(home, unit, { version });
      return;
    }
    if (plan.target === 'git') {
      if (context.early === true) {
        const checked = verifyGit(exec, info, version, plan.manifest);
        context.gitChecked = checked;
        writeState(home, unit, { ...stateOf(info, plan.manifest, version, 'verified'), commit: checked.commit });
        if (context.tracking) finishRun(home, unit, { version });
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
      if (!plan.workspaceOnly && context.tracking) finishRun(home, unit, { version });
      return;
    }
    const files = verifyRegistry(exec, info, manifest.name, version, plan.manifest);
    context.verifiedFiles = files;
    writeState(home, unit, stateOf(info, plan.manifest, version, 'verified'));
    if (context.tracking) finishRun(home, unit, { version });
    return;
  }
  if (step.kind === 'index') {
    if (plan.target === 'market') {
      if (context.tracking) advanceRun(home, unit, { phase: 'version', version });
      const index = updateMarketIndex({
        ...indexOptionsOf(context),
        manifest: plan.marketManifest,
        files: context.packFiles ?? [],
        publish: {},
        ...(context.journal?.run === undefined ? {} : { resume: context.journal.run }),
        ...(context.tracking ? { onStep: (patch) => advanceRun(home, unit, patch) } : {}),
      });
      if (index.updated !== true || index.commit === undefined || index.commit === '') {
        if (index.code === 'market-owner') {
          if (context.tracking) {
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
        if (context.tracking) interruptRun(home, unit, failure);
        throw new ResumableError(`发布在第 ${String(index.phase ?? 'index')} 步中断：${failure.text}`, {
          unit,
          target: plan.target,
          version,
          phase: index.phase ?? 'index',
          ...(index.branch === undefined ? {} : { branch: index.branch }),
        });
      }
      context.index = index;
      return;
    }
    const publish =
      plan.target === 'git'
        ? { git: { url: context.info.url, commit: context.gitChecked.commit, path: context.info.packagePath } }
        : { registry: context.info.registry };
    context.index = updateMarketIndex({
      ...indexOptionsOf(context),
      manifest: plan.manifest,
      publish,
    });
    return;
  }
  if (step.kind === 'refresh') {
    const result = refreshMarketEntry({
      plan: context.indexPlan,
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
  if (step.kind === 'finish') {
    if (plan.mode !== 'verify') {
      if (plan.target === 'market' && context.index !== undefined) {
        const path = context.index.path ?? marketArtifactPath(plan.manifest.name);
        const journalNow = context.tracking ? readState(home, unit)?.run : undefined;
        writeStateKeepingRun(home, unit, {
          target: 'market',
          name: plan.manifest.name,
          version,
          status: 'verified',
          at: new Date().toISOString(),
          url: context.index.url,
          branch: context.index.branch,
          commit: context.index.commit,
          path,
          ...(context.tracking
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
      if (plan.mode === 'index-only' && plan.target === 'git' && context.early !== true) {
        const state = readState(home, unit);
        writeStateKeepingRun(home, unit, {
          ...stateOf(context.info, plan.manifest, version, 'verified'),
          commit: context.gitChecked.commit,
          ...(context.tracking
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
  throw new ReleaseError(`未知的发布步骤：${String(step.kind)}`);
}

function rollbackOf(context, error) {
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
  if (resumeNow && askedTarget !== undefined && askedTarget !== journal?.target) {
    throw new ReleaseError(`这条继续运行的记录属于出口 ${String(journal?.target)}，和 --target ${askedTarget} 不一致`);
  }
  const askedResumeVersion = parsed.value('--version');
  if (
    resumeNow &&
    askedResumeVersion !== undefined &&
    typeof journal?.version === 'string' &&
    askedResumeVersion !== journal.version
  ) {
    throw new ReleaseError(
      `这条继续运行的记录版本是 ${journal.version}，和 --version ${askedResumeVersion} 不一致`,
      2,
    );
  }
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
      executeStep(step, context);
    }
  } catch (error) {
    rollbackOf(context, error);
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
        process.stdout.write(`${JSON.stringify({ ok: false, target: error.extra.target, needsUser: error.toJSON() })}\n`);
      } else {
        console.error(error.text);
      }
      process.exit(3);
    }
    if (error instanceof ResumableError) {
      if (options.has('--json')) {
        process.stdout.write(`${JSON.stringify(error.toJSON())}\n`);
      } else {
        console.error(`✖ ${error.message}`);
        console.error('  该中断可以继续：添加 --resume 再次运行。');
      }
      process.exit(4);
    }
    if (error instanceof ReleaseError) {
      console.error(`✖ ${error.message}`);
      process.exit(error.code);
    }
    throw error;
  }
}
