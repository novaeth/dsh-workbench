import { closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { execa } from 'execa';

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
  return execa(PNPM, args, {
    cwd: PROFILE,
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

const fd = openSync(join(VERSIONS, '1.0.0', 'node_modules', CORE, 'marker.txt'), 'r');
pointTo('1.0.0');
check('目标被打开时换指针仍成功', versionHere() === '1.0.0', versionHere());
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
