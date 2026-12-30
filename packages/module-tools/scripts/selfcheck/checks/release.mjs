import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { assembleMarketIndex, collectMarketEntryFiles } from '@dsh-workbench/shared/host-internal/supply';

import { NeedsUser, ReleaseError, ResumableError, runRelease } from '../../../src/release/release.mjs';
import { releasePlanOf } from '../../../src/release/release-plan.mjs';
import { withCleanup } from '../lib.mjs';

function packageOf(overrides = {}) {
  return {
    name: '@demo/probe',
    version: '0.1.0',
    private: true,
    description: 'probe',
    scripts: { build: 'x', typecheck: 'x', test: 'x', selfcheck: 'x' },
    dsh: { workbench: { unit: 'probe' }, workbenchFaces: { host: 'src/host.ts', client: 'src/client.tsx' } },
    ...overrides,
  };
}

const FILES = [
  { path: 'client.js', size: 10 },
  { path: 'cordis.patch.yml', size: 10 },
  { path: 'dist/host.js', size: 10 },
  { path: 'package.json', size: 10 },
  { path: 'README.md', size: 10 },
  { path: 'CHANGELOG.md', size: 10 },
];

const CHANGELOG = [
  '# 更新日志',
  '',
  '## v0.1.2',
  '',
  '`2026-10-26`',
  '',
  '### ✨ 新增',
  '',
  '- 两点一版',
  '',
  '## v0.1.1',
  '',
  '`2026-10-26`',
  '',
  '### ✨ 新增',
  '',
  '- 一点一版',
  '',
  '## v0.1.0',
  '',
  '`2026-10-26`',
  '',
  '### ✨ 新增',
  '',
  '- 一点零版',
  '',
].join('\n');

const COMMIT = 'a'.repeat(40);

const ASSET_FILES = ['dist', 'client.js', 'CHANGELOG.md', 'assets'];
const DECLARED_ASSET_FILES = [...ASSET_FILES, 'images/**/*.png'];
const PACKED_ASSET_FILES = [...FILES, { path: 'assets/note.txt', size: 10 }];
const TEAM_ARGS = ['--target', 'team', '--registry', 'https://npm.demo.test/'];

function assetManifest(extra = {}) {
  return packageOf({ files: ASSET_FILES, ...extra });
}

function writeAsset(dir) {
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'assets', 'note.txt'), 'note\n');
}

function expectReleaseError(error, needles, hint) {
  if (!(error instanceof ReleaseError)) throw new Error(`${hint}：${error?.message ?? error}`);
  for (const needle of Array.isArray(needles) ? needles : [needles]) {
    if (!error.message.includes(needle)) throw new Error(`${hint}：${error.message}`);
  }
}

async function expectReleaseFailure(dir, home, fake, args, needles, hint) {
  const error = await failureIn(dir, home, fake, args);
  expectReleaseError(error, needles, hint);
}

function designOf(checked) {
  return {
    unit: 'probe',
    name: '@demo/probe',
    oneLine: 'probe',
    panel: [{ cell: 'c', conclusion: 'c', link: '' }],
    states: [],
    config: [],
    capabilities: [],
    linkage: [],
    datasource: { read: 'r', params: 'p', credentials: 'c', notLoggedIn: 'n', timeout: 't' },
    writes: [],
    acceptance: [
      { step: '打开面板', checked },
      { step: '点刷新', checked },
    ],
  };
}

function probeOf({ checked = true, manifest = packageOf(), changelog = CHANGELOG } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-rel-'));
  mkdirSync(join(dir, 'dist'), { recursive: true });
  writeFileSync(join(dir, 'dist', 'host.js'), 'built');
  writeFileSync(join(dir, 'client.js'), 'built');
  writeFileSync(join(dir, 'README.md'), '# probe\n');
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(dir, 'design.json'), `${JSON.stringify(designOf(checked), null, 2)}\n`);
  writeFileSync(join(dir, 'cordis.patch.yml'), '- id: probe\n');
  if (changelog !== undefined) writeFileSync(join(dir, 'CHANGELOG.md'), changelog);
  return dir;
}

function readIndex(repo) {
  const root = join(repo, 'market');
  if (!existsSync(root)) return readIndex(repo);
  const assembled = assembleMarketIndex(collectMarketEntryFiles(root));
  if (!assembled.ok) throw new Error(`索引组装不过：${JSON.stringify(assembled.problems)}`);
  return JSON.parse(JSON.stringify(assembled.index));
}

function indexExists(repo) {
  return existsSync(join(repo, 'market')) || existsSync(join(repo, 'market.json'));
}

function homeOf() {
  return mkdtempSync(join(tmpdir(), 'wb-rel-home-'));
}

function ok(stdout = '') {
  return { status: 0, stdout, stderr: '' };
}

function fail(stderr = '') {
  return { status: 1, stdout: '', stderr };
}

function fakeExec(root, plan = {}) {
  const pushes = [...(plan.pushes ?? [])];
  const state = {
    published: new Set(plan.versions ?? []),
    tags: new Set(),
    commits: 0,
    pushes: 0,
    publishCalls: 0,
    staged: [],
    removals: [],
    commitIdentities: [],
  };
  const readManifest = () => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const fileNameOf = () => {
    const manifest = readManifest();
    return `${manifest.name.replace(/^@/, '').replace(/[/\\]/g, '-')}-${manifest.version}.tgz`;
  };
  const exec = (command, argv, _options = {}) => {
    if (command.endsWith('node') || command.endsWith('node.exe')) {
      if (plan.gateFail === true && argv.includes('build')) return fail('build failed');
      if (plan.checkFail === true && (argv.includes('check') || argv.includes('design'))) {
        return fail('check failed');
      }
      return ok();
    }
    if (command === 'npm') {
      const verb = argv[0];
      if (verb === 'whoami') return plan.whoami === undefined ? ok('demo\n') : plan.whoami;
      if (verb === 'run') return plan.gateFail === true ? fail('gate failed') : ok();
      if (verb === 'view') {
        if (argv.includes('dist.tarball')) return ok(`{"version":"${argv[1].split('@').pop()}"}`);
        const version = String(argv[1]).split('@').pop();
        return state.published.has(version) ? ok(`{"version":"${version}"}`) : fail('E404 Not Found');
      }
      if (verb === 'publish') {
        state.publishCalls += 1;
        if (plan.publish !== undefined) return plan.publish;
        const version = readManifest().version;
        state.published.add(version);
        return ok();
      }
      if (verb === 'pack') {
        if (argv.includes('--dry-run')) return ok(JSON.stringify([{ files: plan.files ?? FILES }]));
        const at = argv.indexOf('--pack-destination');
        const out = at === -1 ? root : argv[at + 1];
        const filename = fileNameOf();
        writeFileSync(join(out, filename), 'tgz');
        return ok(JSON.stringify([{ filename, files: plan.files ?? FILES }]));
      }
      return ok();
    }
    if (command === 'git') {
      let at = argv[0] === '-C' ? 2 : 0;
      while (argv[at] === '-c') at += 2;
      const verb = argv[at];
      const rest = argv.slice(at + 1);
      if (verb === 'rev-parse' && rest[0] === '--show-toplevel') {
        return plan.gitTop === undefined ? ok(root) : plan.gitTop;
      }
      if (verb === 'rev-parse' && rest[0] === '--abbrev-ref') return ok('main\n');
      if (verb === 'rev-parse' && rest[0] === '-q') {
        return state.tags.has(rest[2].replace('refs/tags/', '')) ? ok('') : fail();
      }
      if (verb === 'rev-parse' && rest[0]?.endsWith('^{commit}')) return ok(`${COMMIT}\n`);
      if (verb === 'rev-parse' && rest[0] === 'HEAD') return ok(`${COMMIT}\n`);
      if (verb === 'remote') return ok('https://github.com/demo/probe.git\n');
      if (verb === 'config') {
        if (rest[0] === 'user.name') return plan.authorName === undefined ? ok('') : ok(`${plan.authorName}\n`);
        if (rest[0] === 'user.email') return plan.authorEmail === undefined ? ok('') : ok(`${plan.authorEmail}\n`);
        return ok('');
      }
      if (verb === 'status') return ok(plan.dirty ?? '');
      if (verb === 'add') {
        const at = rest.indexOf('--');
        state.staged.push(...(at === -1 ? rest : rest.slice(at + 1)));
        return ok();
      }
      if (verb === 'rm' || verb === 'reset') {
        state.removals.push(verb);
        return ok();
      }
      if (verb === 'commit') {
        state.commits += 1;
        state.commitIdentities.push(argv.join(' '));
        return ok();
      }
      if (verb === 'tag') {
        state.tags.add(rest[0]);
        return ok();
      }
      if (verb === 'push') {
        state.pushes += 1;
        if (pushes.length > 0) return pushes.shift();
        return plan.push === undefined ? ok() : plan.push;
      }
      if (verb === 'ls-remote') return ok(`${plan.remoteHead ?? COMMIT}\trefs/heads/main\n`);
      if (verb === 'ls-tree') {
        return ok(`${(plan.gitFiles ?? FILES.map((one) => one.path)).join('\n')}\n`);
      }
      return ok();
    }
    return ok();
  };
  return { exec, state };
}

function releaseIn(dir, home, fake, args) {
  return runRelease({ root: dir, home, args, exec: fake.exec, out: () => {}, err: () => {} });
}

function releaseCase(title, options, body) {
  return {
    title,
    async run(_ctx, report) {
      const dir = probeOf(options.probe ?? {});
      const home = homeOf();
      const dirs = [dir, home];
      const repo = options.repo === undefined ? undefined : mkdtempSync(join(tmpdir(), options.repo));
      if (repo !== undefined) dirs.push(repo);
      const fake = fakeExec(dir, options.plan);
      await withCleanup(title, report, dirs, () => body({ dir, home, repo, fake, dirs }));
    },
  };
}

function failureOf(promise) {
  return promise.then(
    () => undefined,
    (error) => error,
  );
}

function failureIn(dir, home, fake, args) {
  return failureOf(releaseIn(dir, home, fake, args));
}

function manifestTextOf(dir) {
  return readFileSync(join(dir, 'package.json'), 'utf8');
}

function manifestIn(dir) {
  return JSON.parse(manifestTextOf(dir));
}

function writeManifestIn(dir, manifest) {
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

function shippedManifestOf(repo) {
  return JSON.parse(readFileSync(join(repo, 'artifacts', '@demo', 'probe', 'package.json'), 'utf8'));
}

function stateFileOf(home) {
  return join(home, 'workbench', 'releases', 'probe.json');
}

function releaseStateOf(home) {
  return JSON.parse(readFileSync(stateFileOf(home), 'utf8'));
}

function hasReleaseState(home) {
  return existsSync(stateFileOf(home));
}

function assertManifestSame(dir, before, hint) {
  if (manifestTextOf(dir) !== before) throw new Error(hint);
}

function assertNoPublish(fake, hint) {
  if (fake.state.publishCalls !== 0) throw new Error(hint);
}

function assertNoReleaseState(home, hint) {
  if (hasReleaseState(home)) throw new Error(hint);
}

function assertReleaseHeld(dir, home, fake, before) {
  assertManifestSame(dir, before, 'package.json 字节被改了');
  assertNoPublish(fake, '不该发布');
  assertNoReleaseState(home, '不该写发布状态');
}

async function releaseWithSnapshot(dir, home, fake, args) {
  const before = manifestTextOf(dir);
  const result = await releaseIn(dir, home, fake, args);
  return { before, result };
}

async function needsUserIn(dir, home, fake, args, step) {
  const error = await failureIn(dir, home, fake, args);
  if (!(error instanceof NeedsUser) || error.step !== step) {
    throw new Error(`没拦住 ${step}：${error?.message ?? error}`);
  }
  return error;
}

async function releaseErrorIn(dir, home, fake, args, needle, hint) {
  const error = await failureIn(dir, home, fake, args);
  if (!(error instanceof ReleaseError)) throw new Error(`${hint}：${error?.message ?? error}`);
  if (needle !== undefined && !error.message.includes(needle)) throw new Error(`${hint}：${error.message}`);
  return error;
}

function editManifestIn(dir, changes) {
  const manifest = manifestIn(dir);
  Object.assign(manifest, changes);
  writeManifestIn(dir, manifest);
}

function marketCaseOptions(repo, author, plan, extra = {}) {
  return repoCaseOptions(repo, packageOf({ ...(author === undefined ? {} : { author }), ...extra }), plan);
}

function marketCase(title, repo, author, body) {
  return releaseCase(title, marketCaseOptions(repo, author), body);
}

function failurePlanCase(title, key, message, body) {
  return releaseCase(title, { plan: { [key]: fail(message) } }, body);
}

function repoCaseOptions(repo, manifest, plan) {
  return {
    probe: { manifest },
    repo,
    ...(plan === undefined ? {} : { plan }),
  };
}

function assertCommitIdentities(fake, name, email) {
  if (fake.state.commitIdentities.length !== 2) {
    throw new Error(`产物与索引该各提交一次，实际 ${String(fake.state.commitIdentities.length)} 次`);
  }
  for (const line of fake.state.commitIdentities) {
    if (!line.includes(`user.name=${name}`) || !line.includes(`user.email=${email}`)) {
      throw new Error(`commit 没带作者署名：${line}`);
    }
  }
}

async function failedReleaseWithSnapshot(dir, home, fake, args) {
  const before = manifestTextOf(dir);
  return { error: await failureIn(dir, home, fake, args), before };
}

function publishMarket(dir, home, fake, repo) {
  return releaseIn(dir, home, fake, ['--index', repo, '--yes', '--json']);
}

async function marketThenEdit(dir, home, fake, repo, changes) {
  await publishMarket(dir, home, fake, repo);
  editManifestIn(dir, changes);
}

function assertArtifactsAbsent(repo) {
  if (existsSync(join(repo, 'artifacts')) || indexExists(repo)) {
    throw new Error('校验失败却写了市场产物或索引');
  }
}

export const checks = [
  releaseCase(
    'release：team 源发完写元数据、从源上核包、状态落 verified',
    {},
    async ({ dir, home, fake }) => {
      const result = await releaseIn(dir, home, fake, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--yes', '--json']);
      const manifest = manifestIn(dir);
      if (result.target !== 'team' || result.version !== '0.1.0') throw new Error(`结果不对：${JSON.stringify(result)}`);
      if (manifest.private === true) throw new Error('private 还在');
      if (manifest.license !== 'UNLICENSED') throw new Error(`license 不对：${manifest.license}`);
      if (manifest.publishConfig?.registry !== 'https://npm.demo.test/') throw new Error('registry 没写');
      if (!fake.state.published.has('0.1.0')) throw new Error('没有 publish');
      const state = releaseStateOf(home);
      if (state.status !== 'verified') throw new Error(`状态不对：${state.status}`);
    },
  ),
  releaseCase(
    'release：验收没打完不发（用户说"没问题"是闸，不是提示；--preflight 也不让它走到审批之后）',
    { probe: { checked: false }, plan: { gateFail: true } },
    async ({ dir, home, fake }) => {
      const args = ['--target', 'team', '--registry', 'https://npm.demo.test/'];
      const before = manifestTextOf(dir);
      await needsUserIn(dir, home, fake, [...args, '--yes'], 'acceptance');
      if (fake.state.publishCalls !== 0) throw new Error('验收没过却跑了 publish');
      if (manifestTextOf(dir) !== before) throw new Error('验收没过却改了 package.json');
      await needsUserIn(dir, home, fake, [...args, '--preflight'], 'acceptance');
    },
  ),
  releaseCase(
    'release：tarball 零凭据打包、保留 private、状态落 verified',
    {},
    async ({ dir, home, fake }) => {
      const result = await releaseIn(dir, home, fake, ['--target', 'tarball', '--yes', '--json']);
      const manifest = manifestIn(dir);
      if (result.target !== 'tarball' || result.file === undefined) throw new Error('没有安装包路径');
      if (!existsSync(result.file)) throw new Error('安装包没落盘');
      if (manifest.private !== true) throw new Error('tarball 不该摘 private');
      if (fake.state.publishCalls !== 0) throw new Error('tarball 不该 publish');
      if (!result.install.includes(result.file)) throw new Error('安装命令没带文件路径');
      const state = releaseStateOf(home);
      if (state.status !== 'verified' || state.target !== 'tarball') throw new Error('状态不对');
    },
  ),
  releaseCase(
    'release：public 缺 license 先问人；给了 license 才发',
    {},
    async ({ dir, home, fake }) => {
      await needsUserIn(dir, home, fake, ['--target', 'public', '--yes'], 'license');
      const result = await releaseIn(dir, home, fake, ['--target', 'public', '--license', 'MIT', '--yes', '--json']);
      const manifest = manifestIn(dir);
      if (result.target !== 'public' || manifest.license !== 'MIT') throw new Error('public 没发成');
      if (manifest.publishConfig?.access !== 'public') throw new Error('access 不是 public');
    },
  ),
  failurePlanCase(
    'release：public 要验证码时给确切命令，--verify 只核不发',
    'publish',
    'npm error code EOTP\none-time password required',
    async ({ dir, home, fake }) => {
      const error = await needsUserIn(dir, home, fake, ['--target', 'public', '--license', 'MIT', '--yes'], 'otp');
      if (!String(error.command).includes('npm publish')) throw new Error('没给确切 publish 命令');
      const manifest = manifestIn(dir);
      if (manifest.private === true) throw new Error('OTP 交接前不该把 private 放回去');
      fake.state.published.add('0.1.0');
      const verified = await releaseIn(dir, home, fake, ['--verify', '--target', 'public', '--version', '0.1.0', '--json']);
      if (verified.verified !== true) throw new Error('--verify 没核过');
    },
  ),
  releaseCase(
    'release：git 提交产物 + tag + push，发后核 tag 内容',
    {},
    async ({ dir, home, fake }) => {
      const result = await releaseIn(dir, home, fake, ['--target', 'git', '--yes', '--json']);
      if (result.target !== 'git' || result.git?.tag !== 'probe@0.1.0') throw new Error('git 结果不对');
      if (manifestIn(dir).private !== true) throw new Error('git 不该摘 private');
      if (fake.state.commits !== 1 || fake.state.pushes !== 2) throw new Error('没提交/推送');
      if (!result.install.includes('git+https://github.com/demo/probe.git#probe@0.1.0')) {
        throw new Error(`安装 spec 不对：${result.install}`);
      }
      const state = releaseStateOf(home);
      if (state.status !== 'verified' || state.commit !== COMMIT) throw new Error('状态不对');
    },
  ),
  failurePlanCase(
    'release：git 没远端 / 工作区脏都先问人，不提交',
    'gitTop',
    'not a git repository',
    async ({ dir, home, fake }) => {
      await needsUserIn(dir, home, fake, ['--target', 'git', '--yes'], 'git-remote');
      const dirty = fakeExec(dir, { dirty: ' M src/host.ts\n' });
      await needsUserIn(dir, home, dirty, ['--target', 'git', '--yes'], 'git-dirty');
      if (dirty.state.commits !== 0) throw new Error('脏工作区还提交了');
    },
  ),
  releaseCase(
    'release：git push 失败后保留 commit，重跑只补推不重复提交',
    {},
    async ({ dir, home }) => {
      const failing = fakeExec(dir, { push: fail('permission denied') });
      await needsUserIn(dir, home, failing, ['--target', 'git', '--yes'], 'git-auth');
      const state = releaseStateOf(home);
      if (state.status !== 'committed') throw new Error(`失败后状态不对：${state.status}`);
      const retry = fakeExec(dir, { versions: ['0.1.0'] });
      const second = await releaseIn(dir, home, retry, ['--target', 'git', '--yes', '--json']);
      if (second.verified !== true) throw new Error('重跑没核过');
      if (retry.state.commits !== 0) throw new Error('重跑又提交了一次');
      if (retry.state.pushes === 0) throw new Error('重跑没补推');
    },
  ),
  failurePlanCase(
    'release：team 发布失败把 private 放回去；没登录先问人且不跑门禁',
    'publish',
    'E500 boom',
    async ({ dir, home, fake }) => {
      await releaseErrorIn(dir, home, fake, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--yes'], undefined, '发布失败没报 ReleaseError');
      const manifest = manifestIn(dir);
      if (manifest.private !== true) throw new Error('失败后 private 没放回去');
      const anonymous = fakeExec(dir, { whoami: fail('npm error code ENEEDAUTH'), gateFail: true, checkFail: true });
      const beforeLogin = manifestTextOf(dir);
      await needsUserIn(dir, home, anonymous, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--yes'], 'login');
      assertManifestSame(dir, beforeLogin, '没登录就改了 package.json');
      assertNoPublish(anonymous, '没登录却跑了 publish');
    },
  ),

  releaseCase(
    'release：dry-run 只预览，不写盘、不 publish、不留状态',
    {},
    async ({ dir, home, fake }) => {
      const { before, result } = await releaseWithSnapshot(dir, home, fake, ['--target', 'tarball', '--dry-run', '--json']);
      if (result.dryRun !== true) throw new Error('dryRun 不是 true');
      if (manifestIn(dir).private !== true) throw new Error('dry-run 改了 private');
      assertReleaseHeld(dir, home, fake, before);
      if (existsSync(join(home, 'workbench', 'artifacts', 'probe'))) throw new Error('dry-run 建了产物目录');
    },
  ),
  releaseCase(
    'release：没给 target 时，有私源走 team，没有就走 tarball',
    {},
    async ({ home }) => {
      const teamDir = probeOf({
        manifest: packageOf({ publishConfig: { registry: 'https://npm.demo.test/' } }),
      });
      const tarDir = probeOf();
      const team = fakeExec(teamDir);
      const tar = fakeExec(tarDir);
      const a = await releaseIn(teamDir, home, team, ['--dry-run', '--json']);
      const b = await releaseIn(tarDir, homeOf(), tar, ['--dry-run', '--json']);
      if (a.target !== 'team') throw new Error(`有私源没走 team：${a.target}`);
      if (b.target !== 'tarball') throw new Error(`没私源没走 tarball：${b.target}`);
    },
  ),
  releaseCase(
    'release：local 是空操作，不跑门禁、不发任何东西',
    {},
    async ({ dir, home, fake }) => {
      const { before, result } = await releaseWithSnapshot(dir, home, fake, ['--target', 'local', '--json']);
      if (result.target !== 'local') throw new Error('target 不是 local');
      assertReleaseHeld(dir, home, fake, before);
    },
  ),
  failurePlanCase(
    'release：public 名字被占 → needsUser name，且把 private 放回去',
    'publish',
    'npm error E403 Forbidden name already exists',
    async ({ dir, home, fake }) => {
      await needsUserIn(dir, home, fake, ['--target', 'public', '--license', 'MIT', '--yes'], 'name');
      const manifest = manifestIn(dir);
      if (manifest.private !== true) throw new Error('失败后 private 没放回去');
    },
  ),
  releaseCase(
    'release：状态是 published 时重跑只核验，不再发一版',
    {},
    async ({ dir, home, fake }) => {
      await releaseIn(dir, home, fake, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--yes', '--json']);
      const file = stateFileOf(home);
      const state = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, `${JSON.stringify({ ...state, status: 'published' }, null, 2)}\n`);
      const before = fake.state.publishCalls;
      const second = await releaseIn(dir, home, fake, ['--target', 'team', '--json']);
      const after = fake.state.publishCalls;
      if (second.verified !== true || after !== before) throw new Error('重跑没核验或又发了一版');
    },
  ),

  marketCase(
    'release：配了可写索引就默认发市场，产物与索引都进仓库',
    'wb-rel-market-',
    'Probe <probe@example.com>',
    async ({ dir, home, fake, repo }) => {
      const result = await publishMarket(dir, home, fake, repo);
      if (result.target !== 'market') throw new Error(`没默认走 market：${result.target}`);
      if (!existsSync(join(repo, 'artifacts', '@demo', 'probe', 'package.json'))) throw new Error('产物没进仓库');
      if (!indexExists(repo)) throw new Error('索引没写');
      if (!result.install.includes('&path:/artifacts/@demo/probe')) throw new Error(`安装 spec 不对：${result.install}`);
      if (fake.state.publishCalls !== 0) throw new Error('market 不该 publish');
      if (fake.state.pushes !== 2) throw new Error('应该推两次（产物 + 索引）');
      const state = releaseStateOf(home);
      if (state.target !== 'market' || state.commit !== COMMIT) throw new Error('状态不对');
    },
  ),
  releaseCase(
    'release：市场发布中断落 journal，--resume 跳过门禁、接着补完',
    marketCaseOptions('wb-rel-resume-', 'Probe <probe@example.com>'),
    async ({ dir, home, repo }) => {
      const failing = fakeExec(dir, { pushes: [ok(), fail('permission denied'), fail('permission denied')] });
      const first = await failureIn(dir, home, failing, ['--index', repo, '--yes', '--json']);
      if (!(first instanceof ResumableError)) throw new Error(`中断没给可续跑错误：${first?.message ?? first}`);
      if (first.resume?.phase !== 'index') throw new Error(`phase 不对：${String(first.resume?.phase)}`);
      const state = releaseStateOf(home);
      if (state.run?.state !== 'interrupted') throw new Error(`journal 没落 interrupted：${String(state.run?.state)}`);
      if (state.run?.phase !== 'index') throw new Error(`journal phase 不对：${String(state.run?.phase)}`);
      if (state.run?.artifactPushed !== true) throw new Error('没记下产物已推上去');
      if (state.run?.indexPlan === undefined) throw new Error('没记下索引计划');
      const retry = fakeExec(dir, { gateFail: true, checkFail: true });
      const second = await releaseIn(dir, home, retry, ['--resume', '--yes', '--json']);
      if (second.target !== 'market') throw new Error(`续跑没走市场：${String(second.target)}`);
      if (second.market?.updated !== true) throw new Error(`续跑没更新索引：${second.market?.reason}`);
      if (!second.install.includes('&path:/artifacts/@demo/probe')) throw new Error(`安装 spec 不对：${second.install}`);
      const done = releaseStateOf(home);
      if (done.run?.state !== 'done' || done.status !== 'verified') throw new Error('续跑没落 done');
    },
  ),
  releaseCase(
    'release：团队源没配 → needsUser registry；scope 不对 → needsUser scope',
    {},
    async ({ dir, home }) => {
      const bare = fakeExec(dir);
      await needsUserIn(dir, home, bare, ['--target', 'team', '--yes'], 'registry');
      const scoped = fakeExec(dir, { publish: fail('npm error E402 Payment Required scope') });
      await needsUserIn(dir, home, scoped, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--yes'], 'scope');
    },
  ),
  releaseCase(
    'release：这一版没有更新日志 → needsUser changelog，门禁都不跑',
    {
      probe: { changelog: '# 更新日志\n\n## v0.1.0\n\n`2026-10-01`\n\n### ✨ 新增\n\n- 老版本\n' },
      plan: { versions: ['0.1.0'], gateFail: true, checkFail: true },
    },
    async ({ dir, home, fake }) => {
      const before = manifestTextOf(dir);
      const error = await needsUserIn(dir, home, fake, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--yes'], 'changelog');
      if (!String(error.command).includes('--changelog-note')) {
        throw new Error(`没给补更新日志的命令：${String(error.command)}`);
      }
      assertReleaseHeld(dir, home, fake, before);
    },
  ),
  releaseCase(
    'release：带上这一版的 note 就写进 CHANGELOG，产物再把这一版发出去',
    {
      probe: { changelog: '# 更新日志\n\n## v0.1.0\n\n`2026-10-01`\n\n### ✨ 新增\n\n- 老版本\n' },
      plan: { versions: ['0.1.0'] },
    },
    async ({ dir, home, fake }) => {
      const result = await releaseIn(dir, home, fake, [
        '--target',
        'team',
        '--registry',
        'https://npm.demo.test/',
        '--changelog-note',
        '这一版修了一条',
        '--changelog-type',
        'fixed',
        '--yes',
        '--json',
      ]);
      if (result.version !== '0.1.1') throw new Error(`版本不对：${String(result.version)}`);
      if (result.changelog?.action !== 'written') throw new Error(`没写更新日志：${JSON.stringify(result.changelog)}`);
      if (result.changelog?.version !== '0.1.1') throw new Error('更新的版本不对');
      const text = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
      if (!text.includes('## v0.1.1')) throw new Error('没写这一版的标题');
      if (!text.includes('### 🐛 修复')) throw new Error('没按分类写');
      if (!text.includes('- 这一版修了一条')) throw new Error('条目没写进去');
      if (!fake.state.published.has('0.1.1')) throw new Error('没有 publish');
    },
  ),
  releaseCase(
    'release：没写作者时从 git config 补上，索引与产物都带 author',
    marketCaseOptions('wb-rel-author-', undefined, { authorName: 'Probe', authorEmail: 'probe@example.com' }),
    async ({ dir, home, fake, repo }) => {
      const result = await releaseIn(dir, home, fake, ['--index', repo, '--yes', '--json']);
      if (!result.changes.includes('author ← git config')) {
        throw new Error(`changes 里没记作者来源：${JSON.stringify(result.changes)}`);
      }
      const shipped = shippedManifestOf(repo);
      if (shipped.author !== 'Probe <probe@example.com>') throw new Error(`产物里的 author 不对：${shipped.author}`);
      const index = readIndex(repo);
      if (index.plugins[0]?.author !== 'Probe <probe@example.com>') throw new Error('索引里没写作者');
      if (!existsSync(join(repo, 'artifacts', '@demo', 'probe', 'CHANGELOG.md'))) throw new Error('更新日志没随产物发布');
    },
  ),
  marketCase(
    'release：索引与产物的提交用模块作者署名（不是本机 fallback 那个 ksen@host）',
    'wb-rel-sign-',
    { name: '陈康', email: 'kang@example.com' },
    async ({ dir, home, fake, repo }) => {
      const result = await publishMarket(dir, home, fake, repo);
      if (result.target !== 'market') throw new Error(`没走市场：${result.target}`);
      assertCommitIdentities(fake, '陈康', 'kang@example.com');
      const index = readIndex(repo);
      if (index.plugins[0]?.author !== '陈康') throw new Error(`索引作者不对：${String(index.plugins[0]?.author)}`);
    },
  ),
  releaseCase(
    'release：--author 换署名：写回 package.json，产物、索引与提交都用它',
    marketCaseOptions('wb-rel-author-flag-', '旧署名', { authorName: '本机', authorEmail: 'local@example.com' }),
    async ({ dir, home, fake, repo }) => {
      const result = await releaseIn(dir, home, fake, ['--index', repo, '--author', '陈康 <kang@example.com>', '--yes', '--json']);
      if (!result.changes.includes('author ← --author')) {
        throw new Error(`changes 里没记这次换署名：${JSON.stringify(result.changes)}`);
      }
      const manifest = manifestIn(dir);
      if (manifest.author !== '陈康 <kang@example.com>') throw new Error(`manifest 没换：${manifest.author}`);
      const shipped = shippedManifestOf(repo);
      if (shipped.author !== '陈康 <kang@example.com>') throw new Error(`产物里没换：${shipped.author}`);
      const index = readIndex(repo);
      if (index.plugins[0]?.author !== '陈康 <kang@example.com>') throw new Error(`索引里没换：${String(index.plugins[0]?.author)}`);
      assertCommitIdentities(fake, '陈康', 'kang@example.com');
    },
  ),
  marketCase(
    'release：市集标题取模块自己的 messages（<unit>.cardTitle），不用往 package.json 里补',
    'wb-rel-title-',
    'Probe <probe@example.com>',
    async ({ dir, home, fake, repo }) => {
      mkdirSync(join(dir, 'src'), { recursive: true });
      writeFileSync(
        join(dir, 'src', 'messages.ts'),
        [
          'export const messages = {',
          "  zh: { 'probe.cardTitle': '探针' },",
          "  en: { 'probe.cardTitle': 'Probe' },",
          '};',
          '',
        ].join('\n'),
      );
      await publishMarket(dir, home, fake, repo);
      const index = readIndex(repo);
      if (index.plugins[0]?.title?.zh !== '探针' || index.plugins[0]?.title?.en !== 'Probe') {
        throw new Error(`索引标题不对：${JSON.stringify(index.plugins[0]?.title)}`);
      }
    },
  ),
  marketCase(
    'release：--refresh 只改索引里的元数据（标题），版本号与产物都不动',
    'wb-rel-refresh-',
    'Probe <probe@example.com>',
    async ({ dir, home, fake, repo }) => {
      mkdirSync(join(dir, 'src'), { recursive: true });
      const messages = (name) =>
        ['export const messages = {', `  zh: { 'probe.cardTitle': '${name}' },`, '  en: {', "    'probe.cardTitle': 'Probe',", '  },', '};', ''].join('\n');
      writeFileSync(join(dir, 'src', 'messages.ts'), messages('旧名'));
      await publishMarket(dir, home, fake, repo);
      writeFileSync(join(dir, 'src', 'messages.ts'), messages('新名'));
      const result = await releaseIn(dir, home, fake, ['--index', repo, '--refresh', '--target', 'market', '--yes', '--json']);
      if (result.refresh !== true || result.refreshed !== true) {
        throw new Error(`没标记成刷新：${JSON.stringify({ refresh: result.refresh, refreshed: result.refreshed })}`);
      }
      const index = readIndex(repo);
      const entry = index.plugins[0];
      if (entry.title?.zh !== '新名') throw new Error(`标题没刷：${JSON.stringify(entry.title)}`);
      if (entry.versions.length !== 1 || entry.versions[0].version !== '0.1.0') {
        throw new Error(`版本被动了：${JSON.stringify(entry.versions.map((one) => one.version))}`);
      }
      if (fake.state.commits !== 3) throw new Error(`提交次数不对（应只多一次索引提交）：${String(fake.state.commits)}`);
      const again = await releaseIn(dir, home, fake, ['--index', repo, '--refresh', '--target', 'market', '--yes', '--json']);
      if (again.refreshed !== false) throw new Error('元数据没变却又刷了一次');
    },
  ),
  marketCase(
    'release：市场里同名归原主，换署名发被拒且产物不动',
    'wb-rel-owner-',
    '甲 <jia@example.com>',
    async ({ dir, home, fake, repo }) => {
      await marketThenEdit(dir, home, fake, repo, { version: '0.1.1', author: '乙 <yi@example.com>' });
      await releaseErrorIn(dir, home, fake, ['--index', repo, '--yes', '--json'], '已经有主', '没拦住');
      const shipped = shippedManifestOf(repo);
      if (shipped.version !== '0.1.0') throw new Error(`别人的产物被动了：${shipped.version}`);
      const index = readIndex(repo);
      const entry = index.plugins[0];
      if (entry.owner !== '甲 <jia@example.com>') throw new Error(`owner 被换了：${String(entry.owner)}`);
      if (entry.versions.length !== 1 || entry.versions[0].version !== '0.1.0') {
        throw new Error(`索引版本被动了：${JSON.stringify(entry.versions.map((one) => one.version))}`);
      }
    },
  ),
  marketCase(
    'release：原主只换了署名格式（姓名不变）还能发，owner 不动',
    'wb-rel-owner-format-',
    '陈康',
    async ({ dir, home, fake, repo }) => {
      await publishMarket(dir, home, fake, repo);
      editManifestIn(dir, { version: '0.1.1', author: '陈康 <kang@example.com>' });
      const result = await releaseIn(dir, home, fake, ['--index', repo, '--yes', '--json']);
      if (result.version !== '0.1.1') throw new Error(`版本不对：${String(result.version)}`);
      const index = readIndex(repo);
      const entry = index.plugins[0];
      if (entry.owner !== '陈康') throw new Error(`owner 跟着署名漂了：${String(entry.owner)}`);
      if (!entry.versions.some((one) => one.version === '0.1.1')) {
        throw new Error(`新版本没进索引：${JSON.stringify(entry.versions.map((one) => one.version))}`);
      }
      const shipped = shippedManifestOf(repo);
      if (shipped.version !== '0.1.1') throw new Error(`产物没跟上：${shipped.version}`);
    },
  ),
  marketCase(
    'release：没有署名不许往市场里发，仓库一个字节都不写',
    'wb-rel-anon-',
    undefined,
    async ({ dir, home, fake, repo }) => {
      await releaseErrorIn(dir, home, fake, ['--index', repo, '--yes', '--json'], '名字要有主人', '没拦住');
      if (existsSync(join(repo, 'artifacts')) || indexExists(repo)) {
        throw new Error('没署名却往仓库里写了东西');
      }
    },
  ),
  releaseCase(
    'release：refresh 之后别人用旧标题发新版，不会把标题改回去',
    marketCaseOptions('wb-rel-refresh-stale-', '甲 <jia@example.com>', undefined, { title: '标题 A' }),
    async ({ dir, home, fake, repo }) => {
      await releaseIn(dir, home, fake, ['--index', repo, '--yes', '--json']);
      editManifestIn(dir, { title: '标题 B' });
      await releaseIn(dir, home, fake, ['--index', repo, '--refresh', '--target', 'market', '--yes', '--json']);
      editManifestIn(dir, { title: '标题 A', version: '0.1.1' });
      await releaseIn(dir, home, fake, ['--index', repo, '--changelog-note', '新版本', '--yes', '--json']);
      const index = readIndex(repo);
      const entry = index.plugins[0];
      if (entry.title?.zh !== '标题 B') throw new Error(`标题被旧 checkout 改回去了：${JSON.stringify(entry.title)}`);
      if (!entry.versions.some((one) => one.version === '0.1.1')) throw new Error('新版本没进索引');
    },
  ),
  marketCase(
    'release：别人的条目不能靠 --refresh 改署名',
    'wb-rel-refresh-owner-',
    '甲 <jia@example.com>',
    async ({ dir, home, fake, repo }) => {
      await publishMarket(dir, home, fake, repo);
      editManifestIn(dir, { author: '乙 <yi@example.com>' });
      const before = fake.state.commits;
      await releaseErrorIn(dir, home, fake, ['--index', repo, '--refresh', '--target', 'market', '--yes', '--json'], '已经有主', '没拦住');
      const index = readIndex(repo);
      const entry = index.plugins[0];
      if (entry.owner !== '甲 <jia@example.com>') throw new Error(`owner 被换了：${String(entry.owner)}`);
      if (entry.author !== '甲 <jia@example.com>') throw new Error(`署名被换了：${String(entry.author)}`);
      if (fake.state.commits !== before) throw new Error(`被拒的刷新还提交了一次：${String(fake.state.commits)}`);
    },
  ),
  marketCase(
    'release：换一个包名但沿用同一个 unit 会被拒，旧产物不动',
    'wb-rel-unit-',
    '甲 <jia@example.com>',
    async ({ dir, home, fake, repo }) => {
      await publishMarket(dir, home, fake, repo);
      const manifest = manifestIn(dir);
      manifest.name = '@demo/other';
      manifest.version = '0.1.1';
      writeManifestIn(dir, manifest);
      await releaseErrorIn(dir, home, fake, ['--index', repo, '--yes', '--json'], '模块标识', '没拦住');
      if (!existsSync(join(repo, 'artifacts', '@demo', 'probe', 'package.json'))) {
        throw new Error('旧产物被删了');
      }
      if (existsSync(join(repo, 'artifacts', '@demo', 'other'))) throw new Error('新包名也写了产物');
      const index = readIndex(repo);
      if (index.plugins.length !== 1 || index.plugins[0].name !== '@demo/probe') {
        throw new Error(`索引被动了：${JSON.stringify(index.plugins.map((one) => one.name))}`);
      }
    },
  ),
  marketCase(
    'release：--label 只进索引条目，package.json 一个字节不动（最多两个）',
    'wb-rel-label-',
    'Probe <probe@example.com>',
    async ({ dir, home, fake, repo }) => {
      const result = await releaseIn(dir, home, fake, ['--index', repo, '--yes', '--json', '--label', '发布编排', '--label', '构建状态']);
      const manifest = manifestIn(dir);
      if (manifest.dsh?.workbench?.market !== undefined) {
        throw new Error(`标签写进了 package.json（协议不认 market 这个键）：${JSON.stringify(manifest.dsh.workbench.market)}`);
      }
      if (manifest.dsh?.workbench?.unit !== 'probe') throw new Error('发布把 unit 改了');
      const entry = readIndex(repo).plugins[0];
      if (entry.metadata?.labels?.join(',') !== '发布编排,构建状态') {
        throw new Error(`标签没进索引：${JSON.stringify(entry.metadata)}`);
      }
      if (entry.metadata?.unit !== 'probe') throw new Error('索引里的 unit 丢了');
      if (!Array.isArray(result.labels) || result.labels.join(',') !== '发布编排,构建状态') {
        throw new Error(`结果里没说标签：${JSON.stringify(result.labels)}`);
      }
      const tooMany = await failureIn(dir, home, fake, ['--index', repo, '--yes', '--json', '--label', '一', '--label', '二', '--label', '三']);
      if (!(tooMany instanceof ReleaseError) || !tooMany.message.includes('最多两个')) {
        throw new Error(`三个标签没拦住：${tooMany?.message ?? tooMany}`);
      }
    },
  ),
  releaseCase(
    'release：--preflight 只做发布前检查 —— 不跑门禁、不写盘、不发布、不留状态',
    { plan: { gateFail: true, checkFail: true } },
    async ({ dir, home, fake }) => {
      const before = manifestTextOf(dir);
      const changelogBefore = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
      const result = await releaseIn(dir, home, fake, [
        '--target',
        'team',
        '--registry',
        'https://npm.demo.test/',
        '--preflight',
        '--json',
      ]);
      if (result.preflight !== true || result.target !== 'team' || result.version !== '0.1.0') {
        throw new Error(`预检结果不对：${JSON.stringify(result)}`);
      }
      if (!Array.isArray(result.files) || !result.files.includes('dist/host.js')) {
        throw new Error(`预检没给出打包清单：${JSON.stringify(result.files)}`);
      }
      if (manifestTextOf(dir) !== before) throw new Error('预检改了 package.json');
      if (readFileSync(join(dir, 'CHANGELOG.md'), 'utf8') !== changelogBefore) throw new Error('预检改了 CHANGELOG.md');
      if (fake.state.publishCalls !== 0) throw new Error('预检跑了 publish');
      if (existsSync(stateFileOf(home))) throw new Error('预检写了发布状态');
    },
  ),
  releaseCase(
    'release：--preflight 缺更新日志先问人，也不写 CHANGELOG',
    { probe: { changelog: '# 更新日志\n\n## v0.0.9\n\n`2026-10-01`\n\n### ✨ 新增\n\n- 老版本\n' } },
    async ({ dir, home, fake }) => {
      const before = readFileSync(join(dir, 'CHANGELOG.md'), 'utf8');
      await needsUserIn(dir, home, fake, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--preflight'], 'changelog');
      if (readFileSync(join(dir, 'CHANGELOG.md'), 'utf8') !== before) throw new Error('预检写了更新日志');
    },
  ),
  releaseCase(
    'release：--preflight 不改署名，也不接受和 --dry-run 一起用',
    { plan: { authorName: '本机', authorEmail: 'local@example.com' } },
    async ({ dir, home, fake }) => {
      const before = manifestTextOf(dir);
      await releaseIn(dir, home, fake, [
        '--target',
        'team',
        '--registry',
        'https://npm.demo.test/',
        '--preflight',
        '--json',
      ]);
      if (manifestTextOf(dir) !== before) throw new Error('预检把推断的署名写了进去');
      const conflict = await failureIn(dir, home, fake, ['--target', 'team', '--preflight', '--dry-run']);
      if (!(conflict instanceof ReleaseError) || !conflict.message.includes('--preflight')) {
        throw new Error(`没有拦住 --preflight + --dry-run：${conflict?.message ?? conflict}`);
      }
    },
  ),
  marketCase(
    'release：--preflight 认 --author（市场里有主，且不写进 package.json）',
    'wb-rel-preflight-author-',
    '丙 <bing@example.com>',
    async ({ dir, home, fake, repo }) => {
      const { version: firstVersion } = await releaseIn(dir, home, fake, ['--index', repo, '--yes', '--json']);
      if (firstVersion !== '0.1.0') throw new Error(`首版不对：${String(firstVersion)}`);
      const manifest = manifestIn(dir);
      delete manifest.author;
      manifest.version = '0.1.1';
      writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      const before = manifestTextOf(dir);
      const result = await releaseIn(dir, home, fake, [
        '--index',
        repo,
        '--target',
        'market',
        '--preflight',
        '--author',
        '丙 <bing@example.com>',
        '--changelog-note',
        '第二版',
        '--json',
      ]);
      if (result.preflight !== true) throw new Error('预检没认这次发布');
      if (result.version !== '0.1.1' || result.target !== 'market') {
        throw new Error(`预检结果不对：${JSON.stringify(result)}`);
      }
      if (manifestTextOf(dir) !== before) throw new Error('预检把署名写进了 package.json');
      const entry = readIndex(repo).plugins[0];
      if (entry.owner !== '丙 <bing@example.com>') throw new Error(`索引里的主人不对：${String(entry.owner)}`);
      if (entry.versions.length !== 1) throw new Error(`预检就加了版本：${JSON.stringify(entry.versions.map((one) => one.version))}`);
    },
  ),
  releaseCase(
    'release：files 声明项没命中 npm pack 清单就失败（不允许静默丢文件）',
    { probe: { manifest: packageOf({ files: DECLARED_ASSET_FILES }) } },
    async ({ dir, home, fake }) => {
      await expectReleaseFailure(
        dir,
        home,
        fake,
        ['--target', 'tarball', '--dry-run', '--json'],
        ['assets', 'images/**/*.png'],
        '缺什么没说清',
      );
    },
  ),
  releaseCase(
    'release：files 的目录与 glob 命中 npm pack 清单就放行',
    {
      probe: {
        manifest: packageOf({ files: DECLARED_ASSET_FILES }),
      },
      plan: {
        files: [
          ...FILES,
          { path: 'assets/a.txt', size: 10 },
          { path: 'images/logo.png', size: 10 },
        ],
      },
    },
    async ({ dir, home, fake }) => {
      const result = await releaseIn(dir, home, fake, ['--target', 'tarball', '--dry-run', '--json']);
      if (result.dryRun !== true) throw new Error(`没放行：${JSON.stringify(result)}`);
      if (!result.files.includes('assets/a.txt') || !result.files.includes('images/logo.png')) {
        throw new Error(`清单没列出额外资源：${JSON.stringify(result.files)}`);
      }
    },
  ),
  releaseCase(
    'release：声明 dsh.bundle 的模块缺 cordis.patch.yml 在写入前失败',
    {
      probe: {
        manifest: packageOf({
          dsh: {
            workbench: { unit: 'probe' },
            bundle: { patch: './cordis.patch.yml' },
            workbenchFaces: { host: 'src/host.ts', client: 'src/client.tsx' },
          },
        }),
      },
      plan: { files: FILES.filter((one) => one.path !== 'cordis.patch.yml') },
    },
    async ({ dir, home, fake }) => {
      await expectReleaseFailure(
        dir,
        home,
        fake,
        ['--target', 'tarball', '--dry-run', '--json'],
        'cordis.patch.yml',
        '没拦住缺 cordis.patch.yml',
      );
    },
  ),
  releaseCase(
    'release：--preflight 也核对打包清单，缺声明项先报缺什么',
    { probe: { manifest: assetManifest() } },
    async ({ dir, home, fake }) => {
      await expectReleaseFailure(dir, home, fake, [...TEAM_ARGS, '--preflight', '--json'], 'assets', '预检没核对声明项');
    },
  ),
  releaseCase(
    'release：实际发布前也核对打包清单，缺声明项不发布也不改 package.json',
    { probe: { manifest: assetManifest() } },
    async ({ dir, home, fake }) => {
      const before = manifestTextOf(dir);
      await expectReleaseFailure(dir, home, fake, [...TEAM_ARGS, '--yes', '--json'], 'assets', '实际发布没核对清单');
      if (fake.state.publishCalls !== 0) throw new Error('缺声明项还跑了 npm publish');
      if (manifestTextOf(dir) !== before) throw new Error('缺声明项改了 package.json');
    },
  ),
  releaseCase(
    'release：市场写产物前就拦住缺声明项，不留产物目录与索引',
    {
      probe: {
        manifest: assetManifest({ author: 'Probe <probe@example.com>' }),
      },
      repo: 'wb-rel-pack-deny-',
    },
    async ({ dir, home, fake, repo }) => {
      await expectReleaseFailure(dir, home, fake, ['--index', repo, '--dry-run', '--json'], 'assets', '没拦住');
      assertArtifactsAbsent(repo);
    },
  ),
  releaseCase(
    'release：git 发布按打包清单暂存，files 里的额外资源进提交，不删已跟踪源码',
    {
      probe: { manifest: assetManifest() },
      plan: { files: PACKED_ASSET_FILES, dirty: '?? assets/note.txt' },
    },
    async ({ dir, home, fake }) => {
      writeAsset(dir);
      const result = await releaseIn(dir, home, fake, ['--target', 'git', '--yes', '--json']);
      if (result.target !== 'git' || result.git?.commit === undefined) {
        throw new Error(`git 发布没完成：${JSON.stringify(result)}`);
      }
      if (fake.state.staged.length === 0) throw new Error('没有 git add');
      if (!fake.state.staged.includes('assets/note.txt')) {
        throw new Error(`额外资源没进暂存：${fake.state.staged.join(' ')}`);
      }
      if (fake.state.staged.includes('notes.txt')) throw new Error('未声明的文件进了暂存');
      if (fake.state.removals.length > 0) throw new Error('发布删除了已有文件');
    },
  ),
  releaseCase(
    'release：git tag 里带着仓库源码（src/）也不算产物泄漏',
    {
      plan: { gitFiles: [...FILES.map((one) => one.path), 'src/host.ts'] },
    },
    async ({ dir, home, fake }) => {
      const result = await releaseIn(dir, home, fake, ['--target', 'git', '--yes', '--json']);
      if (result.git?.commit === undefined) throw new Error(`tag 核对没通过：${JSON.stringify(result)}`);
    },
  ),
  releaseCase(
    'release：registry 与 tarball 预检用同一份打包清单，files 的额外文件都在',
    {
      probe: { manifest: assetManifest() },
      plan: { files: PACKED_ASSET_FILES },
    },
    async ({ dir, home, fake }) => {
      writeAsset(dir);
      const team = await releaseIn(dir, home, fake, [...TEAM_ARGS, '--dry-run', '--json']);
      const tarball = await releaseIn(dir, home, fake, ['--target', 'tarball', '--dry-run', '--json']);
      for (const result of [team, tarball]) {
        if (!Array.isArray(result.files) || !result.files.includes('assets/note.txt')) {
          throw new Error(`${result.target} 清单缺额外文件：${JSON.stringify(result.files)}`);
        }
      }
    },
  ),
  releaseCase(
    'release：--verify 的 registry 包也套同一套声明项检查',
    { probe: { manifest: assetManifest() } },
    async ({ dir, home, fake }) => {
      await expectReleaseFailure(
        dir,
        home,
        fake,
        [...TEAM_ARGS, '--verify', '--version', '0.1.0', '--json'],
        'assets',
        '核对没套声明项策略',
      );
    },
  ),
  releaseCase(
    'release：--author 过了所有闸之前不写 package.json（失败闸字节不变）',
    { plan: { gateFail: true, checkFail: true } },
    async ({ dir, home, fake }) => {
      const { before, error } = await failedReleaseWithSnapshot(dir, home, fake, [
        '--target',
        'team',
        '--registry',
        'https://npm.demo.test/',
        '--author',
        '新人 <new@example.com>',
        '--yes',
        '--json',
      ]);
      if (!(error instanceof ReleaseError)) throw new Error(`门禁失败没报 ReleaseError：${error?.message ?? error}`);
      if (manifestTextOf(dir) !== before) throw new Error('闸失败后 package.json 字节变了');
      assertNoPublish(fake, '闸失败却发布了');
    },
  ),
  releaseCase(
    'release：registry 的 runChecks 失败时 package.json 字节不变，也不发布',
    { plan: { checkFail: true } },
    async ({ dir, home, fake }) => {
      const { before, error } = await failedReleaseWithSnapshot(dir, home, fake, ['--target', 'team', '--registry', 'https://npm.demo.test/', '--yes', '--json']);
      if (!(error instanceof ReleaseError)) throw new Error(`runChecks 失败没报 ReleaseError：${error?.message ?? error}`);
      assertManifestSame(dir, before, 'runChecks 失败后 package.json 字节变了');
      assertNoPublish(fake, 'runChecks 失败却发布了');
    },
  ),
  releaseCase(
    'release：tarball 发布也跑 runChecks，失败时 package.json 字节不变',
    { plan: { checkFail: true } },
    async ({ dir, home, fake }) => {
      const before = manifestTextOf(dir);
      await releaseErrorIn(dir, home, fake, ['--target', 'tarball', '--yes', '--json'], 'dsh-wb-module check', 'tarball 发布没跑 runChecks');
      assertManifestSame(dir, before, 'tarball 的 runChecks 失败后 package.json 字节变了');
    },
  ),
  releaseCase(
    'release：git 发布也跑 runChecks，失败时不提交也不写 package.json',
    { plan: { checkFail: true } },
    async ({ dir, home, fake }) => {
      const before = manifestTextOf(dir);
      const error = await failureIn(dir, home, fake, ['--target', 'git', '--yes', '--json']);
      if (!(error instanceof ReleaseError) || !error.message.includes('dsh-wb-module check')) {
        throw new Error(`git 发布没跑到 runChecks：${error?.message ?? error}`);
      }
      assertManifestSame(dir, before, 'git 的 runChecks 失败后 package.json 字节变了');
      if (fake.state.commits !== 0 || fake.state.pushes !== 0) throw new Error('runChecks 失败却提交或推送了');
    },
  ),
  marketCase(
    'release：--refresh --author 的 package.json 只等刷新成功后才写（失败字节不变）',
    'wb-rel-refresh-author-bytes-',
    '甲',
    async ({ dir, home, fake, repo }) => {
      await publishMarket(dir, home, fake, repo);
      const before = manifestTextOf(dir);
      const failing = fakeExec(dir, { push: fail('permission denied') });
      await releaseErrorIn(dir, home, failing, [
        '--index',
        repo,
        '--refresh',
        '--target',
        'market',
        '--author',
        '甲 <jia@example.com>',
        '--yes',
        '--json',
      ], '刷新市场元数据失败', '刷新失败没按 Refresh 失败返回');
      assertManifestSame(dir, before, '刷新失败后 --refresh --author 改了 package.json');
    },
  ),
  marketCase(
    'release：--refresh --author 在刷新成功后把署名写回 package.json 与索引',
    'wb-rel-refresh-author-ok-',
    '甲',
    async ({ dir, home, fake, repo }) => {
      await publishMarket(dir, home, fake, repo);
      const result = await releaseIn(dir, home, fake, [
        '--index',
        repo,
        '--refresh',
        '--target',
        'market',
        '--author',
        '甲 <jia@example.com>',
        '--yes',
        '--json',
      ]);
      if (result.refreshed !== true) throw new Error(`没刷新成功：${JSON.stringify(result)}`);
      if (!result.changes.includes('author ← --author')) throw new Error(`changes 没记署名：${JSON.stringify(result.changes)}`);
      const manifest = manifestIn(dir);
      if (manifest.author !== '甲 <jia@example.com>') throw new Error(`package.json 署名不对：${manifest.author}`);
      const index = readIndex(repo);
      if (index.plugins[0]?.author !== '甲 <jia@example.com>') throw new Error('索引署名不对');
    },
  ),
  {
    title: 'release：计划把所有闸排在 package.json 与市场索引写入之前',
    async run(_ctx, report) {
      const title = 'release：计划把所有闸排在 package.json 与市场索引写入之前';
      await withCleanup(title, report, [], () => {
      const manifest = packageOf({ author: 'Probe <probe@example.com>' });
      const indexPlan = {
        source: { kind: 'git', url: 'https://git.example.com/market.git' },
        policy: 'artifacts-in-repo',
        policyStated: true,
        origin: 'argument',
      };
      const flags = {
        verify: false,
        dryRun: false,
        workspaceOnly: false,
        indexOnly: false,
        preflight: false,
        refresh: false,
        resume: false,
        yes: true,
        public: false,
        git: false,
        registry: undefined,
      };
      const asked = {
        labels: [],
        category: '',
        changelogNote: '',
        changelogKind: 'changed',
      };
      const facts = {
        manifest,
        flags,
        asked,
        indexPlan,
        targetInfo: { target: 'market', kind: 'market', url: indexPlan.source.url },
        authored: {},
        published: [],
        versionExists: () => false,
        fingerprint: '',
        changelogText: CHANGELOG,
        registryConfigured: '',
      };
      const market = releasePlanOf(facts);
      const marketKinds = market.steps.map((one) => one.kind);
      const marketOf = (kind) => marketKinds.indexOf(kind);
      if (market.mode !== 'publish' || market.target !== 'market') {
        throw new Error(`市场计划不对：${market.mode}/${market.target}`);
      }
      if (marketOf('writeManifest') === -1 || marketOf('index') === -1) throw new Error('市场计划缺写步骤');
      for (const gate of ['claim', 'changelogGate', 'journal', 'acceptanceGate', 'gate', 'checks']) {
        const at = marketOf(gate);
        if (at === -1) throw new Error(`市场计划缺闸 ${gate}`);
        if (at > marketOf('index') || at > marketOf('writeManifest')) {
          throw new Error(`市场闸 ${gate} 排在写入之后：${marketKinds.join(' / ')}`);
        }
      }
      if (market.manifest.dsh?.workbench?.market !== undefined) throw new Error('labels/category 进了 package.json');
      const registry = releasePlanOf({
        ...facts,
        flags: { ...flags, public: false, git: false },
        asked: { ...asked, target: 'team' },
        targetInfo: {
          target: 'team',
          kind: 'registry',
          registry: 'https://npm.demo.test/',
          access: 'restricted',
        },
        license: 'UNLICENSED',
      });
      const registryKinds = registry.steps.map((one) => one.kind);
      const registryOf = (kind) => registryKinds.indexOf(kind);
      if (registry.target !== 'team') throw new Error(`registry 出口不对：${registry.target}`);
      if (registryOf('checks') === -1 || registryOf('writeManifest') === -1) {
        throw new Error(`registry 计划缺检查或写入：${registryKinds.join(' / ')}`);
      }
      if (registryOf('checks') > registryOf('writeManifest')) {
        throw new Error(`registry 的 checks 排在 writeManifest 之后：${registryKinds.join(' / ')}`);
      }
      if (registryOf('licenseGate') === -1 || registryOf('loginGate') === -1) {
        throw new Error('registry 计划缺 license/login 闸');
      }
      for (const kind of ['claim', 'changelogGate', 'journal', 'acceptanceGate', 'licenseGate', 'loginGate', 'gate', 'checks']) {
        const at = registryOf(kind);
        if (at > registryOf('writeManifest') || at > registryOf('publish')) {
          throw new Error(`registry 闸 ${kind} 排在写入之后：${registryKinds.join(' / ')}`);
        }
      }
      for (const target of ['tarball', 'git']) {
        const plan = releasePlanOf({
          ...facts,
          flags: { ...flags, public: false, git: false },
          asked: { ...asked, target },
          targetInfo: { target, kind: target },
        });
        const planKinds = plan.steps.map((one) => one.kind);
        const at = planKinds.indexOf('checks');
        if (at === -1) throw new Error(`${target} 计划缺 checks`);
        if (plan.steps[at].runChecks !== true) throw new Error(`${target} 计划没跑 runChecks`);
        if (at > planKinds.indexOf('writeManifest') || at > planKinds.indexOf('publish')) {
          throw new Error(`${target} 的 checks 排在写入之后：${planKinds.join(' / ')}`);
        }
      }
      });
    },
  },
];
