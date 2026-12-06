import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { execa } from 'execa';
import { reconcileWorkbenchLinks } from '../../packages/shared/dist/host.js';
import { pruneVersions } from '../../packages/adapter-probe/dist/self-update/self-update-prune.js';

const IS_WIN = process.platform === 'win32';
const PNPM = IS_WIN ? 'pnpm.cmd' : 'pnpm';
const CORE = '@dsh-workbench/core';
const SPEC = 'link:.dsh-workbench/current/node_modules/@dsh-workbench/core';
const WORK = mkdtempSync(join(tmpdir(), 'wb-pointer-spike-'));
const ROOT = join(WORK, '指针 空格');
const VERSIONS = join(ROOT, 'workbench', 'versions');
const PROFILE = join(ROOT, 'profiles', 'workbench');
const POINTER_DIR = join(PROFILE, '.dsh-workbench');
const POINTER = join(POINTER_DIR, 'current');
const PROFILE_LINK = join(PROFILE, 'node_modules', CORE);
const failures = [];
const REAL = join(homedir(), '.dsh', 'workbench');
const REAL_BEFORE = stamps(REAL);

function stamps(dir) {
  return ['self-update.json', 'self-update-journal.json', 'self-update-reinstall.json'].map((name) => {
    try {
      const info = statSync(join(dir, name));
      return `${name}:${String(info.size)}:${String(info.mtimeMs)}`;
    } catch {
      return `${name}:missing`;
    }
  });
}

function say(line) {
  process.stdout.write(`${line}\n`);
}

function check(name, pass, detail = '') {
  if (pass) {
    say(`✅ ${name}${detail === '' ? '' : ` —— ${detail}`}`);
    return;
  }
  failures.push(name);
  say(`❌ ${name}${detail === '' ? '' : ` —— ${detail}`}`);
}

function tail(result) {
  return `${result.stderr ?? ''}\n${result.stdout ?? ''}`
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(-4)
    .join(' | ');
}

function removeLink(path) {
  try {
    unlinkSync(path);
    return;
  } catch (error) {
    if (error.code === 'ENOENT') return;
    try {
      rmdirSync(path);
      return;
    } catch (again) {
      if (again.code === 'ENOENT') return;
      throw again;
    }
  }
}

function pointTo(version) {
  const target = join(VERSIONS, version);
  const linkTarget = IS_WIN ? target : relative(POINTER_DIR, target);
  mkdirSync(POINTER_DIR, { recursive: true });
  removeLink(POINTER);
  symlinkSync(linkTarget, POINTER, 'junction');
  return linkTarget;
}

function packageFiles(version) {
  const dir = join(VERSIONS, version, 'node_modules', CORE);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: CORE, version }, null, 2)}\n`);
  writeFileSync(join(dir, 'marker.txt'), `${version}\n`);
}

function versionHere() {
  return JSON.parse(readFileSync(join(PROFILE_LINK, 'package.json'), 'utf8')).version;
}

function lockText() {
  return readFileSync(join(PROFILE, 'pnpm-lock.yaml'), 'utf8');
}

function manifestText() {
  return readFileSync(join(PROFILE, 'package.json'), 'utf8');
}

function manifestSpec() {
  return JSON.parse(manifestText()).dependencies[CORE];
}

function lockSpecCount() {
  return lockText().split(SPEC).length - 1;
}

async function pnpm(args) {
  return pnpmIn(PROFILE, args);
}

async function pnpmIn(cwd, args) {
  return execa(PNPM, args, {
    cwd,
    reject: false,
    timeout: 120_000,
    windowsHide: true,
    shell: IS_WIN,
  });
}

function failPnpm(label, result) {
  check(label, result.exitCode === 0, tail(result));
}

packageFiles('1.0.0');
packageFiles('1.1.0');
mkdirSync(join(PROFILE, 'node_modules'), { recursive: true });
writeFileSync(
  join(PROFILE, 'package.json'),
  `${JSON.stringify({ name: 'dsh-profile-pointer-spike', private: true, dependencies: { [CORE]: SPEC } }, null, 2)}\n`,
);
writeFileSync(
  join(PROFILE, 'pnpm-workspace.yaml'),
  'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n',
);
const firstTarget = pointTo('1.0.0');

check('指针是链接', lstatSync(POINTER).isSymbolicLink());
const rawTarget = readlinkSync(POINTER);
check(
  IS_WIN ? 'Windows junction 指向绝对路径' : 'POSIX 指针用相对路径',
  IS_WIN ? isAbsolute(rawTarget) : !isAbsolute(rawTarget),
  rawTarget,
);
check('realpath 指到 1.0.0', realpathSync(POINTER) === realpathSync(join(VERSIONS, '1.0.0')), firstTarget);

const install = await pnpm(['install', '--offline', '--ignore-scripts']);
failPnpm('pnpm install 成功', install);

check('锁保留字面 spec（specifier / version 各一次）', lockSpecCount() === 2, `出现 ${String(lockSpecCount())} 次`);
check('锁里没有版本目录路径', !lockText().includes('/versions/') && !lockText().includes('\\versions\\'));
check('清单仍是字面 spec', manifestSpec() === SPEC, String(manifestSpec()));
check('node_modules 链接是链接', lstatSync(PROFILE_LINK).isSymbolicLink());
const profileLinkTarget = readlinkSync(PROFILE_LINK);
check(
  'node_modules 链接走 current 指针',
  profileLinkTarget.includes('.dsh-workbench') && profileLinkTarget.includes('current'),
  profileLinkTarget,
);
check('realpath 指到 1.0.0', realpathSync(PROFILE_LINK) === realpathSync(join(VERSIONS, '1.0.0', 'node_modules', CORE)));
check('经链接读到 1.0.0', versionHere() === '1.0.0', versionHere());

const frozen = await pnpm(['install', '--offline', '--ignore-scripts', '--frozen-lockfile']);
failPnpm('--frozen-lockfile 通过', frozen);

const manifestBeforeFlip = manifestText();
const lockBeforeFlip = lockText();
pointTo('1.1.0');
check('换指针不重装就换版本', versionHere() === '1.1.0', versionHere());
check('换指针前后清单字节不变', manifestText() === manifestBeforeFlip);
check('换指针前后锁字节不变', lockText() === lockBeforeFlip);

const frozenAfterFlip = await pnpm(['install', '--offline', '--ignore-scripts', '--frozen-lockfile']);
failPnpm('换指针后 --frozen-lockfile 仍通过', frozenAfterFlip);
check('换指针后锁字节仍不变', lockText() === lockBeforeFlip);

pointTo('1.1.0');
const fd = openSync(join(VERSIONS, '1.1.0', 'node_modules', CORE, 'marker.txt'), 'r');
pointTo('1.0.0');
check('正在用的那一条被打开时换指针仍成功', versionHere() === '1.0.0', versionHere());
closeSync(fd);

pointTo('1.1.0');
removeLink(PROFILE_LINK);
const reinstall = await pnpm(['install', '--offline', '--ignore-scripts']);
failPnpm('删掉工作台链接后重装成功', reinstall);
check('重装后仍走指针', versionHere() === '1.1.0', versionHere());
check('重装后锁仍保留字面 spec', lockSpecCount() === 2, `出现 ${String(lockSpecCount())} 次`);

const dep = join(ROOT, 'dep');
mkdirSync(dep, { recursive: true });
writeFileSync(join(dep, 'package.json'), `${JSON.stringify({ name: 'pointer-spike-dep', version: '0.0.0' }, null, 2)}\n`);
const depSpec = relative(PROFILE, dep).split('\\').join('/');
const added = await pnpm(['add', '--offline', '--ignore-scripts', depSpec]);
failPnpm('pnpm add 别的包成功', added);
check('add 后工作台 spec 不变', manifestSpec() === SPEC, String(manifestSpec()));
check('add 后锁仍保留字面 spec', lockSpecCount() === 2, `出现 ${String(lockSpecCount())} 次`);
const removed = await pnpm(['remove', 'pointer-spike-dep']);
failPnpm('pnpm remove 别的包成功', removed);
check('remove 后工作台 spec 不变', manifestSpec() === SPEC, String(manifestSpec()));
check('remove 后锁仍保留字面 spec', lockSpecCount() === 2, `出现 ${String(lockSpecCount())} 次`);

const manifestBeforeDangle = manifestText();
const lockBeforeDangle = lockText();
renameSync(join(VERSIONS, '1.1.0'), join(VERSIONS, '1.1.0.gone'));
let dangleRealpath = false;
try {
  realpathSync(POINTER);
} catch {
  dangleRealpath = true;
}
check('悬空指针 realpath 读不出来', dangleRealpath);
const dangling = await pnpm(['install', '--offline', '--ignore-scripts']);
check('悬空时 pnpm 不改工作台清单', manifestText() === manifestBeforeDangle, `exit=${String(dangling.exitCode)}`);
check('悬空时 pnpm 不改锁', lockText() === lockBeforeDangle);
renameSync(join(VERSIONS, '1.1.0.gone'), join(VERSIONS, '1.1.0'));
check('恢复目标后仍可用', versionHere() === '1.1.0', versionHere());

const LEGACY = join(ROOT, 'profiles', 'legacy');
const LEGACY_VERSIONS = VERSIONS;
packageFiles('1.2.0');
mkdirSync(join(LEGACY, 'node_modules'), { recursive: true });
const legacySpec = (version) => `link:${relative(LEGACY, join(LEGACY_VERSIONS, version, 'node_modules', CORE)).split('\\').join('/')}`;
writeFileSync(
  join(LEGACY, 'package.json'),
  `${JSON.stringify({ name: 'dsh-profile-legacy', private: true, dependencies: { [CORE]: legacySpec('1.2.0') } }, null, 2)}\n`,
);
writeFileSync(join(LEGACY, 'pnpm-workspace.yaml'), 'packages:\n  - .\nnodeLinker: hoisted\n');
failPnpm('旧布局 install 成功', await pnpmIn(LEGACY, ['install', '--offline', '--ignore-scripts']));
const legacyLockBefore = readFileSync(join(LEGACY, 'pnpm-lock.yaml'), 'utf8');
check('旧布局锁里是版本目录路径', legacyLockBefore.includes('/versions/1.2.0/'));

const migrated = reconcileWorkbenchLinks({ profileDir: LEGACY, versionDir: join(LEGACY_VERSIONS, '1.2.0') });
check('迁移改到清单、锁、链接', migrated.changed.length === 1 && migrated.unsupported.length === 0, JSON.stringify(migrated));
const legacyManifest = JSON.parse(readFileSync(join(LEGACY, 'package.json'), 'utf8'));
check('迁移后清单是字面 spec', legacyManifest.dependencies[CORE] === SPEC, String(legacyManifest.dependencies[CORE]));
const legacyLockAfter = readFileSync(join(LEGACY, 'pnpm-lock.yaml'), 'utf8');
check('迁移后锁改成字面 spec（specifier / version 各一次）', legacyLockAfter.split(SPEC).length - 1 === 2);
check('迁移后锁里没有版本目录路径', !legacyLockAfter.includes('/versions/'));
failPnpm('迁移后 --frozen-lockfile 通过', await pnpmIn(LEGACY, ['install', '--offline', '--ignore-scripts', '--frozen-lockfile']));
check('迁移后冻结安装不再改锁字节', readFileSync(join(LEGACY, 'pnpm-lock.yaml'), 'utf8') === legacyLockAfter);

const REG = join(ROOT, 'profiles', 'registry');
const regTarget = join(REG, '.dsh-workbench', 'current');
mkdirSync(join(REG, 'node_modules', '@dsh-workbench'), { recursive: true });
mkdirSync(join(REG, '.dsh-workbench'), { recursive: true });
symlinkSync(IS_WIN ? join(LEGACY_VERSIONS, '1.2.0') : relative(join(REG, '.dsh-workbench'), join(LEGACY_VERSIONS, '1.2.0')), regTarget, 'junction');
writeFileSync(
  join(REG, 'package.json'),
  `${JSON.stringify({ name: 'dsh-profile-registry', private: true, dependencies: { [CORE]: '^1.6.3' } }, null, 2)}\n`,
);
writeFileSync(join(REG, 'pnpm-workspace.yaml'), 'packages:\n  - .\nnodeLinker: hoisted\n');
symlinkSync(join(regTarget, 'node_modules', CORE), join(REG, 'node_modules', CORE), 'junction');
writeFileSync(
  join(REG, 'pnpm-lock.yaml'),
  "lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      '@dsh-workbench/core':\n        specifier: ^1.6.3\n        version: 1.6.3\n\npackages:\n\n  '@dsh-workbench/core@1.6.3':\n    resolution: {integrity: sha512-obsolete}\n\nsnapshots:\n\n  '@dsh-workbench/core@1.6.3': {}\n",
);
writeFileSync(
  join(REG, 'package.json'),
  `${JSON.stringify({ name: 'dsh-profile-registry', private: true, dependencies: { [CORE]: `link:${relative(REG, join(LEGACY_VERSIONS, '1.2.0', 'node_modules', CORE)).split('\\').join('/')}` } }, null, 2)}\n`,
);
const regMigrated = reconcileWorkbenchLinks({ profileDir: REG, versionDir: join(LEGACY_VERSIONS, '1.2.0') });
check('registry 锁条目也改成字面 spec', regMigrated.changed.length === 1 && regMigrated.unsupported.length === 0, JSON.stringify(regMigrated));
const regLock = readFileSync(join(REG, 'pnpm-lock.yaml'), 'utf8');
check('registry 锁的 specifier / version 都换了', regLock.split(SPEC).length - 1 === 2);
check('registry 锁的 packages / snapshots 段原样留着', regLock.includes("'@dsh-workbench/core@1.6.3'") && regLock.includes('snapshots:'));
failPnpm('registry 迁移后 --frozen-lockfile 通过', await pnpmIn(REG, ['install', '--offline', '--ignore-scripts', '--frozen-lockfile']));

const pruned = pruneVersions({ versionsDir: LEGACY_VERSIONS, profilesDir: join(ROOT, 'profiles'), keep: [] });
check('prune 保留指针指着的版本', existsSync(join(LEGACY_VERSIONS, '1.2.0')), JSON.stringify(pruned));
check('prune 清掉没人参考文献的版本', !existsSync(join(LEGACY_VERSIONS, '1.0.0')) || !existsSync(join(LEGACY_VERSIONS, '1.1.0')), JSON.stringify(pruned));

check('全程没碰真实 ~/.dsh', JSON.stringify(stamps(REAL)) === JSON.stringify(REAL_BEFORE), REAL);

if (process.env.WB_POINTER_SPIKE_KEEP === '1') {
  say(`保留现场：${WORK}`);
} else {
  rmSync(WORK, { recursive: true, force: true });
}

if (failures.length > 0) {
  say(`\n${String(failures.length)} 项没过：`);
  for (const name of failures) say(`- ${name}`);
  process.exitCode = 1;
} else {
  say('\n全部通过。');
}