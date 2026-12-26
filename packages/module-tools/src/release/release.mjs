import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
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
import { emit, installOf, marketInstallOf, stateOf } from './release-report.mjs';
import { authorChangeOf } from './release-changelog.mjs';
import {
  CHANGELOG_FILE,
  CHANGELOG_KINDS,
  RELEASE_CONTRACT,
  changelogDate,
  marketArtifactPath,
} from '@dsh-workbench/shared/host';
import { applyChangelog, changelogProblemOf } from './changelog.mjs';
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
  licenseOf,
  repositoryOf,
  targetInfoOf,
  targetOf,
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
  authorTextOf,
  categoryOfManifest,
  claimProblemText,
  identityOf,
  labelsOfManifest,
  marketClaim,
  marketVersionExists,
  missingPublisherText,
  refreshMarketEntry,
  resolveIndexPlan,
  updateMarketIndex,
  verifyMarketArtifact,
} from '../market/market-index.mjs';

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

function bumpVersion(version, kind) {
  const next = semver.inc(String(version), kind);
  if (next === null) throw new ReleaseError(`无法读取当前版本号：${String(version)}`);
  return next;
}

function nextVersion(current, asked, exists) {
  if (asked !== undefined) {
    const version = /^(major|minor|patch)$/.test(asked) ? bumpVersion(current, asked) : asked;
    if (semver.valid(version) === null) {
      throw new ReleaseError(`--version 仅接受 patch / minor / major / x.y.z（收到「${asked}」）`);
    }
    if (exists(version)) throw new ReleaseError(`${version} 已被占用 —— 请更换版本`);
    return version;
  }
  if (!exists(current)) return current;
  for (const kind of ['patch', 'minor', 'major']) {
    const version = bumpVersion(current, kind);
    if (!exists(version)) return version;
  }
  throw new ReleaseError('无法自动增加版本号 —— 请手动指定 --version');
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

function beginVersion(exec, root, context) {
  if (!context.resumeMatchesTree) runChecks(exec, root, context.stageOptions);
  const next = { ...context.manifest, version: context.version };
  if (!context.indexOnly) writeManifest(root, next);
  if (context.tracking) {
    advanceRun(context.home, context.unit, {
      phase: 'version',
      version: context.version,
      fingerprint: artifactFingerprintOf(root, exec),
    });
  }
  writeStateKeepingRun(context.home, context.unit, stateOf(context.info, next, context.version, 'intent'));
  return next;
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

function verifiedSummaryOf(target, manifest, version, fields) {
  return { ok: true, verified: true, target, name: manifest.name, version, ...fields };
}

function registryVerifiedSummaryOf({ target, manifest, version, info, files, changes, changelogReport, market }) {
  return verifiedSummaryOf(target, manifest, version, {
    registry: info.registry,
    changes,
    files,
    ...(changelogReport === undefined ? {} : { changelog: changelogReport }),
    install: installOf(info, manifest.name, version),
    ...(market === undefined ? {} : { market }),
  });
}

function reportVerified(out, json, home, unit, info, manifest, version, summary) {
  writeState(home, unit, { ...stateOf(info, manifest, version, 'verified') });
  emit(out, json, summary);
  return summary;
}

function artifactSummaryOf({ dryRun, target, manifest, version, files, changes, changelogReport }) {
  return {
    ok: true,
    dryRun,
    target,
    name: manifest.name,
    version,
    files,
    changes,
    ...(changelogReport === undefined ? {} : { changelog: changelogReport }),
  };
}

function artifactReleaseOf(exec, root, manifest, version, dryRun, target, changes, changelogReport, extra) {
  const files = checkedLocalFiles(exec, root, manifest);
  return {
    files,
    summary: {
      ...artifactSummaryOf({ dryRun, target, manifest, version, files, changes, changelogReport }),
      ...extra,
    },
  };
}

function settleRegistry(exec, home, unit, tracking, info, manifest, version, target, changes, changelogReport, marketOf) {
  const files = verifyRegistry(exec, info, manifest.name, version, manifest);
  writeState(home, unit, stateOf(info, manifest, version, 'verified'));
  if (tracking) finishRun(home, unit, { version });
  return registryVerifiedSummaryOf({ target, manifest, version, info, files, changes, changelogReport, market: marketOf() });
}

function applyGitChecked(indexOf, summary, next, version, info, checked) {
  summary.files = checked.files;
  summary.git.commit = checked.commit;
  summary.market = indexOf(next, version, {
    git: { url: info.url, commit: checked.commit, path: info.packagePath },
  });
}

function stopSummaryOf(target, manifest, version, changes, changelog, labels, category = '') {
  return {
    ok: true,
    stop: 'workspace-only',
    target,
    name: manifest.name,
    version,
    changes,
    ...(labels.length === 0 ? {} : { labels }),
    ...(category === '' ? {} : { category }),
    ...(changelog === undefined ? {} : { changelog }),
    install: '',
  };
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
  const json = parsed.has('--json');
  const dryRun = parsed.has('--dry-run');
  const verify = parsed.has('--verify');
  const workspaceOnly = parsed.has('--workspace-only');
  const indexOnly = parsed.has('--index-only');
  const preflight = parsed.has('--preflight');
  const gate = parsed.has('--gate');
  const contract = parsed.has('--contract');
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
  const resume = parsed.has('--resume') || indexOnly;
  const journal = indexOnly ? readState(home, unit) : resume ? resumableState(home, unit) : undefined;
  if (indexOnly && (journal === undefined || journal.run === undefined)) {
    throw new ReleaseError('没有可继续运行的发布记录 —— 请先正常发布一次');
  }
  if (resume && !indexOnly && journal === undefined) {
    throw new ReleaseError('没有可继续运行的发布记录 —— 去掉 --resume 后正常发布一次');
  }
  const askedTarget = parsed.value('--target');
  if (resume && askedTarget !== undefined && askedTarget !== journal?.target) {
    throw new ReleaseError(`这条继续运行的记录属于出口 ${String(journal?.target)}，和 --target ${askedTarget} 不一致`);
  }
  const askedResumeVersion = parsed.value('--version');
  if (
    resume &&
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
  const resumeTarget = resume && askedTarget === undefined ? journal?.target : undefined;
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
  if (resume && indexPlan === undefined && journal?.run?.indexPlan !== undefined) {
    indexPlan = journal.run.indexPlan;
  }
  const target = indexOnly
    ? typeof journal?.target === 'string'
      ? journal.target
      : (() => {
          throw new ReleaseError('发布记录中没有出口 —— 请重新发布一次');
        })()
    : (resumeTarget ?? stateTarget ?? targetOf(root, manifest, parsed, indexPlan));
  if (target === 'local') {
    const summary = {
      ok: true,
      ...(workspaceOnly ? { stop: 'workspace-only' } : {}),
      target: 'local',
      name: manifest.name,
      version: manifest.version,
      changes: [],
      install: '',
      text: '未发布，保留在本机。',
    };
    emit(out, json, summary);
    return summary;
  }
  const labels = askedLabels;
  const labelsForIndex = labels.length > 0 ? labels : labelsOfManifest(manifest);
  const labelsChange = verify || labels.length === 0 ? undefined : `标签 ← ${labels.join(' · ')}`;
  const categoryForIndex = askedCategory !== '' ? askedCategory : categoryOfManifest(manifest);
  const categoryChange = verify || askedCategory === '' ? undefined : `分类 ← ${askedCategory}`;
  const explicitApplied = explicitAuthor !== undefined && !verify && !dryRun;
  if (explicitApplied && !indexOnly && !preflight) {
    manifest.author = explicitAuthor;
    writeManifest(root, manifest);
  }
  if (target === 'market') {
    if (indexPlan === undefined) {
      throw new ReleaseError('没有可写的 git 模块来源 —— 请用 --index <仓库> 指定，或先在「模块市场 → 发现」中初始化索引');
    }
    if (indexPlan.policy !== 'artifacts-in-repo') {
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
      throw new ReleaseError('该模块来源是 catalog-only：只接收目录，不存放产物。请使用 --index-policy artifacts-in-repo，或更换为可写仓库');
    }
  }
  const authored = authorChangeOf(root, manifest, exec);
  if (parsed.has('--refresh')) {
    if (dryRun) throw new ReleaseError('--refresh 不支持预览：它只修改索引中的标题 / 作者 / 说明 / 标签');
    if (target !== 'market') throw new ReleaseError('--refresh 仅对市场索引有效（--target market）');
    if (indexPlan === undefined) {
      throw new ReleaseError('没有可写的 git 模块来源 —— 请用 --index <仓库> 指定，或先在「模块市场 → 发现」中初始化索引');
    }
    if (preflight) {
      const publisher = authorTextOf(manifest) || explicitAuthor || authored.author || '';
      if (publisher === '') throw new ReleaseError(missingPublisherText());
      assertClaimOf({ plan: indexPlan, exec, home, name: manifest.name, unit, publisher, target });
      const summary = { ok: true, preflight: true, target, name: manifest.name, version: manifest.version };
      emit(out, json, summary);
      return summary;
    }
    const cardTitle = cardTitleFromMessages(root, unit);
    const titled = cardTitle === undefined ? manifest : { ...manifest, title: cardTitle };
    const publisher = authorTextOf(manifest) || explicitAuthor || authored.author || '';
    const result = refreshMarketEntry({
      plan: indexPlan,
      exec,
      home,
      manifest: titled,
      publisher,
      ...(labelsForIndex.length === 0 ? {} : { labels: labelsForIndex }),
      ...(categoryForIndex === '' ? {} : { category: categoryForIndex }),
    });
    if (result.updated !== true && result.reason !== undefined) {
      throw new ReleaseError(`刷新市场元数据失败：${result.reason}`);
    }
    const summary = {
      ok: true,
      target: 'market',
      refresh: true,
      name: manifest.name,
      version: result.version ?? manifest.version,
      refreshed: result.updated === true,
      market: {
        url: indexPlan.source.url,
        ...(result.branch === undefined ? {} : { branch: result.branch }),
        ...(result.commit === undefined ? {} : { commit: result.commit }),
      },
      changes:
        result.updated === true
          ? [
              '市场元数据已刷新',
              ...(explicitAuthor === undefined ? [] : ['author ← --author']),
              ...(labelsChange === undefined ? [] : [labelsChange]),
              ...(categoryChange === undefined ? [] : [categoryChange]),
            ]
          : [],
      ...(labels.length === 0 ? {} : { labels }),
      ...(categoryForIndex === '' ? {} : { category: categoryForIndex }),
      install: '',
      text:
        result.updated === true
          ? `已刷新 ${manifest.name} 的市场元数据（版本 ${result.version ?? manifest.version} 不变）`
          : `${manifest.name} 的市场元数据本来如此，未修改`,
    };
    emit(out, json, summary);
    return summary;
  }
  const authorChange = explicitAuthor === undefined ? authored.change : 'author ← --author';
  if (!explicitApplied && !indexOnly && !verify && !dryRun && !preflight && authored.author !== undefined) {
    manifest.author = authored.author;
    writeManifest(root, manifest);
  }
  const publisher = authorTextOf(manifest) || explicitAuthor || authored.author || '';
  const writesIndex = indexPlan !== undefined && target !== 'local' && target !== 'tarball';
  if (!workspaceOnly && !verify && !dryRun && writesIndex) {
    if (publisher === '') throw new ReleaseError(missingPublisherText());
    assertClaimOf({ plan: indexPlan, exec, home, name: manifest.name, unit, publisher, target });
  }
  const frozenVersion = (resume || indexOnly) && typeof journal?.version === 'string' ? journal.version : undefined;
  const info =
    target === 'market'
      ? { target: 'market', kind: 'market', url: indexPlan.source.url }
      : targetInfoOf(root, manifest, parsed, home, exec, target, earlyState?.registry);
  const askedVersion = parsed.value('--version');
  const targetVersionOf = () => {
    if (info.kind === 'tarball' || info.kind === 'git') {
      return frozenVersion ?? nextVersion(manifest.version, askedVersion, info.exists);
    }
    if (info.kind === 'registry') {
      return frozenVersion ?? nextVersion(manifest.version, askedVersion, (one) => registryExists(exec, info, manifest.name, one));
    }
    if (info.kind === 'market' && indexPlan !== undefined) {
      return (
        frozenVersion ??
        nextVersion(manifest.version, askedVersion, (one) =>
          marketVersionExists({ plan: indexPlan, exec, home, name: manifest.name, version: one }),
        )
      );
    }
    return frozenVersion ?? nextVersion(manifest.version, askedVersion, () => false);
  };
  const releaseVersion = indexOnly ? frozenVersion : verify ? undefined : targetVersionOf();
  if (indexOnly && releaseVersion === undefined) throw new ReleaseError('发布记录中没有版本号 —— 请重新发布一次');
  const changelogProblem = verify || dryRun || indexOnly ? undefined : changelogProblemOf(root, releaseVersion);
  if (!indexOnly && changelogProblem !== undefined && changelogNote === '') {
    throw new NeedsUser('changelog', changelogProblem.reason, changelogProblem.command, {
      target,
      version: releaseVersion,
    });
  }
  const tracking = !verify && !dryRun && !preflight;
  const fingerprint = resume || tracking ? artifactFingerprintOf(root, exec) : '';
  const resumeMatchesTree =
    resume && frozenVersion !== undefined && (indexOnly || journal?.run?.fingerprint === fingerprint);
  if (tracking && !indexOnly) {
    startRun(home, unit, {
      target,
      name: manifest.name,
      resume,
      ...(frozenVersion === undefined ? {} : { version: frozenVersion }),
      fields: {
        fingerprint,
        ...(indexPlan === undefined
          ? {}
          : { indexPlan: { source: indexPlan.source, policy: indexPlan.policy } }),
      },
    });
  }
  const indexPreviewOf = (name, version) =>
    indexPlan === undefined
      ? undefined
      : {
          kind: 'git',
          url: indexPlan.source.url,
          policy: indexPlan.policy,
          entry: `${name}@${version}`,
          updated: false,
          planned: true,
        };
  const indexOf = (manifestNow, version, publish) => {
    if (indexPlan === undefined) return undefined;
    if (target === 'tarball' || target === 'local') {
      return {
        kind: 'git',
        url: indexPlan.source.url,
        entry: `${manifestNow.name}@${version}`,
        updated: false,
        reason: `${target} 不进入市场索引`,
      };
    }
    return updateMarketIndex({
      plan: indexPlan,
      root,
      manifest: manifestNow,
      unit,
      version,
      publish,
      publisher: authorTextOf(manifestNow),
      metadata: authorChange !== undefined,
      ...(labelsForIndex.length === 0 ? {} : { labels: labelsForIndex }),
      ...(categoryForIndex === '' ? {} : { category: categoryForIndex }),
      exec,
      home,
      now: () => Date.now(),
    });
  };
  let changelogChange;
  const changesOf = (version) => [
    ...(authorChange === undefined ? [] : [authorChange]),
    ...(labelsChange === undefined ? [] : [labelsChange]),
    ...(categoryChange === undefined ? [] : [categoryChange]),
    ...(version === manifest.version ? [] : [`version → ${version}`]),
    ...(changelogChange === undefined ? [] : [changelogChange]),
  ];
  if (verify) {
    const state = earlyState;
    const version = parsed.value('--version') ?? state?.version ?? manifest.version;
    if (info.kind === 'market') {
      if (indexPlan === undefined) throw new ReleaseError('没有可写的 git 模块来源，无法核对本次产物');
      const commit = typeof state?.commit === 'string' ? state.commit : '';
      if (commit === '') throw new ReleaseError('没有记录上次发布的 commit —— 请先正常发布一次再核对');
      let checked;
      try {
        checked = verifyMarketArtifact({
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
      const summary = verifiedSummaryOf(target, manifest, version, {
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
      emit(out, json, summary);
      return summary;
    }
    if (info.kind === 'registry') {
      const files = verifyRegistry(exec, info, manifest.name, version, manifestForVersion(manifest, version));
      const summary = registryVerifiedSummaryOf({ target, manifest, version, info, files, changes: [] });
      return reportVerified(out, json, home, unit, info, manifest, version, summary);
    }
    if (info.kind === 'tarball') {
      const file = state?.file ?? info.fileOf(version);
      if (!existsSync(file)) throw new ReleaseError(`找不到安装包 ${file}`);
      const summary = verifiedSummaryOf(target, manifest, version, {
        file,
        files: [],
        changes: [],
        install: installOf(info, manifest.name, version),
      });
      return reportVerified(out, json, home, unit, info, manifest, version, summary);
    }
    const checked = verifyGit(exec, info, version, manifest);
    const summary = verifiedSummaryOf(target, manifest, version, {
      files: checked.files,
      git: { url: info.url, tag: info.tagOf(version), commit: checked.commit },
      changes: [],
      install: installOf(info, manifest.name, version),
    });
    return reportVerified(out, json, home, unit, info, manifest, version, summary);
  }
  const existing = earlyState;
  if (
    !dryRun &&
    !preflight &&
    parsed.value('--version') === undefined &&
    info.kind === 'registry' &&
    existing?.status === 'published' &&
    existing.target === target &&
    existing.name === manifest.name &&
    existing.version === manifest.version
  ) {
    const version = manifest.version;
    const summary = settleRegistry(
      exec,
      home,
      unit,
      tracking,
      info,
      manifest,
      version,
      target,
      [],
      undefined,
      () => indexOf(manifest, version, { registry: info.registry }),
    );
    emit(out, json, summary);
    return summary;
  }
  if (
    !dryRun &&
    !preflight &&
    parsed.value('--version') === undefined &&
    target === 'git' &&
    existing?.target === 'git' &&
    existing.status === 'committed' &&
    existing.tag === info.tagOf(String(existing.version ?? ''))
  ) {
    const version = String(existing.version);
    gitPushOf(exec, info, version, json);
    const checked = verifyGit(exec, info, version, manifest);
    writeState(home, unit, { ...stateOf(info, manifest, version, 'verified'), commit: checked.commit });
    if (tracking) finishRun(home, unit, { version });
    const summary = verifiedSummaryOf(target, manifest, version, {
      files: checked.files,
      changes: [],
      git: { url: info.url, tag: info.tagOf(version), commit: checked.commit },
      install: installOf(info, manifest.name, version),
      market: indexOf(manifest, version, {
        git: { url: info.url, commit: checked.commit, path: info.packagePath },
      }),
    });
    emit(out, json, summary);
    return summary;
  }
  if (!dryRun && !preflight && !parsed.has('--yes')) {
    throw new ReleaseError('尚未发布：确认后添加 --yes 执行实际发布；仅需预览请添加 --dry-run');
  }
  if (!resumeMatchesTree) {
    if (!existsSync(join(root, DESIGN_FILE))) {
      throw new NeedsUser('acceptance', '还没有 design.json。请先在真实卡片上逐条验证，再运行 design accept。', undefined, {
        target,
      });
    }
    const acceptance = acceptanceOf(root);
    if (acceptance.total === 0) {
      throw new NeedsUser('acceptance', '验收清单为空。请先在真实卡片上逐条验证，再运行 design accept。', undefined, { target });
    }
    if (acceptance.checked < acceptance.total) {
      throw new NeedsUser(
        'acceptance',
        `还有 ${acceptance.total - acceptance.checked} 条验收未勾选（${acceptance.checked}/${acceptance.total}）。请先在真实卡片上完成验证，确认无误后再发布。`,
        undefined,
        { target },
      );
    }
  }
  const earlyLicense = info.kind === 'registry' ? licenseOf(root, manifest, target, parsed) : undefined;
  if (info.kind === 'registry') checkLogin(exec, info);
  if (preflight) {
    const files = localFiles(exec, root);
    checkPublished(files, manifest);
    const summary = { ok: true, preflight: true, target, name: manifest.name, version: releaseVersion, files };
    emit(out, json, summary);
    return summary;
  }
  const changelog = dryRun || indexOnly
    ? undefined
    : applyChangelog(root, {
        version: releaseVersion,
        kind: changelogKind,
        note: changelogNote,
        date: changelogDate(),
      });
  if (!indexOnly && !dryRun && changelog === undefined) {
    const problem = changelogProblemOf(root, releaseVersion);
    throw new NeedsUser(
      'changelog',
      problem?.reason ?? `${CHANGELOG_FILE} 中没有 ${String(releaseVersion)} 的记录`,
      problem?.command,
      { target, version: releaseVersion },
    );
  }
  if (changelog !== undefined && changelog.action === 'written') {
    changelogChange = `CHANGELOG ← ${changelog.version}`;
  }
  const changelogReport =
    changelog === undefined ? undefined : { version: changelog.version, action: changelog.action };
  const capture = json;
  const stageOptions = { cwd: root, capture, err };
  if (!resumeMatchesTree) runGate(exec, root, stageOptions);
  const startVersion = (version) =>
    beginVersion(exec, root, {
      resumeMatchesTree,
      stageOptions,
      manifest,
      version,
      indexOnly,
      tracking,
      home,
      unit,
      info,
    });
  if (tracking) advanceRun(home, unit, { phase: 'gates' });

  if (info.kind === 'market') {
    const version = releaseVersion;
    const { files, summary } = artifactReleaseOf(exec, root, manifest, version, dryRun, target, changesOf(version), changelogReport, {
      ...(labels.length === 0 ? {} : { labels }),
      ...(categoryForIndex === '' ? {} : { category: categoryForIndex }),
      install: '',
      market: indexPreviewOf(manifest.name, version),
    });
    if (dryRun) {
      emit(out, json, summary);
      return summary;
    }
    if (!resumeMatchesTree) runChecks(exec, root, stageOptions);
    if (tracking) advanceRun(home, unit, { phase: 'version', version });
    const next = { ...manifest, version };
    const cardTitle = cardTitleFromMessages(root, unit);
    const titled = cardTitle === undefined ? next : { ...next, title: cardTitle };
    if (workspaceOnly) {
      writeManifest(root, next);
      if (tracking) advanceRun(home, unit, { phase: 'workspace', fingerprint: artifactFingerprintOf(root, exec) });
      const stopSummary = stopSummaryOf(target, next, version, changesOf(version), changelogReport, labels, categoryForIndex);
      emit(out, json, stopSummary);
      return stopSummary;
    }
    const index = updateMarketIndex({
      plan: indexPlan,
      root,
      manifest: titled,
      files,
      unit,
      version,
      publish: {},
      publisher,
      metadata: authorChange !== undefined,
      ...(labelsForIndex.length === 0 ? {} : { labels: labelsForIndex }),
      ...(categoryForIndex === '' ? {} : { category: categoryForIndex }),
      exec,
      home,
      now: () => Date.now(),
      ...(journal?.run === undefined ? {} : { resume: journal.run }),
      ...(tracking ? { onStep: (step) => advanceRun(home, unit, step) } : {}),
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
        target,
        version,
        phase: index.phase ?? 'index',
        ...(index.branch === undefined ? {} : { branch: index.branch }),
      });
    }
    if (!indexOnly) writeManifest(root, next);
    const path = index.path ?? marketArtifactPath(manifest.name);
    const install = marketInstallOf(index.url, index.commit, path);
    const journalNow = tracking ? readState(home, unit)?.run : undefined;
    writeStateKeepingRun(home, unit, {
      target: 'market',
      name: next.name,
      version,
      status: 'verified',
      at: new Date().toISOString(),
      url: index.url,
      branch: index.branch,
      commit: index.commit,
      path,
      ...(tracking
        ? { run: { ...(journalNow ?? {}), state: 'done', phase: 'done', updatedAt: new Date().toISOString() } }
        : {}),
    });
    summary.market = { ...index, commits: 2 };
    summary.install = install;
    emit(out, json, summary);
    return summary;
  }

  if (info.kind === 'tarball') {
    const version = releaseVersion;
    const { summary } = artifactReleaseOf(exec, root, manifest, version, dryRun, target, changesOf(version), changelogReport, {
      file: info.fileOf(version),
      install: installOf(info, manifest.name, version),
    });
    if (dryRun) {
      emit(out, json, summary);
      return summary;
    }
    const next = startVersion(version);
    if (workspaceOnly) {
      const stopSummary = stopSummaryOf(target, next, version, changesOf(version), changelogReport, labels, categoryForIndex);
      emit(out, json, stopSummary);
      return stopSummary;
    }
    let packed = false;
    try {
      const file = packTarball(exec, info, version);
      packed = true;
      writeStateKeepingRun(home, unit, { ...stateOf(info, next, version, 'published'), file });
      const packedFiles = checkedLocalFiles(exec, root, next);
      writeStateKeepingRun(home, unit, { ...stateOf(info, next, version, 'verified'), file });
      if (tracking) finishRun(home, unit, { version });
      summary.file = file;
      summary.files = packedFiles;
      summary.market = indexOf(next, version, {});
      emit(out, json, summary);
      return summary;
    } catch (error) {
      if (!packed) {
        if (!indexOnly) writeManifest(root, manifest);
        if (tracking) {
          interruptRun(home, unit, { code: 'tarball', text: String(error?.message ?? error) });
        } else {
          removeState(home, unit);
        }
      }
      throw error;
    }
  }

  if (info.kind === 'git') {
    const version = releaseVersion;
    const { files, summary } = artifactReleaseOf(exec, root, manifest, version, dryRun, target, changesOf(version), changelogReport, {
      git: { url: info.url, tag: info.tagOf(version) },
      install: installOf(info, manifest.name, version),
      ...(dryRun ? { market: indexPreviewOf(manifest.name, version) } : {}),
    });
    if (dryRun) {
      emit(out, json, summary);
      return summary;
    }
    const next = startVersion(version);
    if (indexOnly) {
      const state = readState(home, unit);
      const checked = verifyGit(exec, info, version, next);
      applyGitChecked(indexOf, summary, next, version, info, checked);
      writeStateKeepingRun(home, unit, {
        ...stateOf(info, next, version, 'verified'),
        commit: checked.commit,
        ...(tracking
          ? { run: { ...(state?.run ?? {}), state: 'done', phase: 'done', updatedAt: new Date().toISOString() } }
          : {}),
      });
      emit(out, json, summary);
      return summary;
    }
    const progress = { committed: false };
    try {
      const commit = gitCommitOf(exec, info, version, capture, progress, identityOf(next), files);
      writeStateKeepingRun(home, unit, { ...stateOf(info, next, version, 'committed'), commit });
      gitPushOf(exec, info, version, capture);
      const checked = verifyGit(exec, info, version, next);
      writeStateKeepingRun(home, unit, {
        ...stateOf(info, next, version, 'verified'),
        commit: checked.commit,
      });
      if (workspaceOnly) {
        const stopSummary = {
          ...stopSummaryOf(target, next, version, changesOf(version), changelogReport, labels, categoryForIndex),
          files: checked.files,
          git: { url: info.url, tag: info.tagOf(version), commit: checked.commit },
        };
        emit(out, json, stopSummary);
        return stopSummary;
      }
      if (tracking) finishRun(home, unit, { version });
      applyGitChecked(indexOf, summary, next, version, info, checked);
      emit(out, json, summary);
      return summary;
    } catch (error) {
      if (!progress.committed) {
        writeManifest(root, manifest);
        if (tracking) {
          interruptRun(home, unit, { code: 'git', text: String(error?.message ?? error) });
        } else {
          removeState(home, unit);
        }
      }
      throw error;
    }
  }

  const original = globalThis.structuredClone(manifest);
  const next = { ...manifest };
  const changes = [];
  if (authorChange !== undefined) changes.push(authorChange);
  const license = earlyLicense;
  if (license !== undefined && next.license !== license) {
    next.license = license;
    changes.push(`license → ${license}`);
  }
  if (next.repository === undefined) {
    const repository = repositoryOf(root, exec);
    if (repository !== undefined) {
      next.repository = repository;
      changes.push('repository ← git remote');
    }
  }
  const publishConfig = { ...(next.publishConfig ?? {}), registry: info.registry, access: info.access };
  if (!isDeepStrictEqual(publishConfig, next.publishConfig ?? {})) {
    next.publishConfig = publishConfig;
    changes.push(`publishConfig → ${info.registry}（${info.access}）`);
  }
  if (next.private === true) {
    delete next.private;
    changes.push('移除 private');
  }
  const version = releaseVersion;
  if (version !== next.version) {
    next.version = version;
    changes.push(`version → ${version}`);
  }
  if (changelogChange !== undefined) changes.push(changelogChange);
  if (dryRun) {
    if (!resumeMatchesTree) runChecks(exec, root, stageOptions);
    const files = checkedLocalFiles(exec, root, next);
    const summary = {
      ok: true,
      dryRun: true,
      target,
      name: next.name,
      version,
      registry: info.registry,
      changes,
      files,
      install: installOf(info, next.name, version),
      market: indexPreviewOf(next.name, version),
    };
    emit(out, json, summary);
    return summary;
  }
  checkedLocalFiles(exec, root, next);
  if (!indexOnly) writeManifest(root, next);
  if (tracking) advanceRun(home, unit, { phase: 'version', version, fingerprint: artifactFingerprintOf(root, exec) });
  let published = false;
  try {
    if (!resumeMatchesTree) runChecks(exec, root, stageOptions);
    writeStateKeepingRun(home, unit, stateOf(info, next, version, 'intent'));
    if (workspaceOnly) {
      const stopSummary = stopSummaryOf(target, next, version, changes, changelogReport, labels, categoryForIndex);
      emit(out, json, stopSummary);
      return stopSummary;
    }
    publishRegistry(exec, root, info, next, version);
    published = true;
    const summary = settleRegistry(
      exec,
      home,
      unit,
      tracking,
      info,
      next,
      version,
      target,
      changes,
      changelogReport,
      () => indexOf(next, version, { registry: info.registry }),
    );
    emit(out, json, summary);
    return summary;
  } catch (error) {
    if (!published && !(error instanceof NeedsUser && error.step === 'otp')) {
      if (!indexOnly) writeManifest(root, original);
      if (tracking) {
        interruptRun(home, unit, { code: 'registry', text: String(error?.message ?? error) });
      } else {
        removeState(home, unit);
      }
    }
    if (published) writeStateKeepingRun(home, unit, stateOf(info, next, version, 'published'));
    throw error;
  }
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
