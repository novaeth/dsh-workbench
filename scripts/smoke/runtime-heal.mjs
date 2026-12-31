import { execa } from 'execa';
import semver from 'semver';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SHELL_KIND, createRealShell, createReporter, loadHost } from './harness.mjs';
import {
  bundleRowVerdict,
  danglingVerdict,
  packedVerdict,
  preflightVerdict,
  productHealVerdict,
  reachabilityVerdict,
  seededVerdict,
  storePinVerdict,
} from './decisions/runtime-heal.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const WORK = mkdtempSync(join(tmpdir(), 'dsh-runtime-heal-'));
const { check, finish } = createReporter();
const apply = (checks) => {
  for (const item of checks) check(item.name, item.ok, item.detail ?? '');
};
const FIXTURE = '@jackwener/opencli';
const FIXTURE_VERSION = '1.0.0';
const FIXTURE_TGZ = join(WORK, 'jackwener-opencli-1.0.0.tgz');

const loadRuntime = () =>
  import(pathToFileURL(join(REPO, 'packages', 'adapter-runtime', 'dist', 'index.js')).href);
const loadProbe = () =>
  import(pathToFileURL(join(REPO, 'packages', 'adapter-probe', 'dist', 'install', 'isolated-install.js')).href);
const loadSharedHost = loadHost;

const pnpm = (args, options = {}) =>
  execa('pnpm', args, {
    reject: false,
    stripFinalNewline: false,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });

const unquote = (value) => value.replace(/^'(.*)'$/su, '$1').replace(/^"(.*)"$/su, '$1');

const storeArgOf = (command) => unquote(/--store-dir\s+(\S+)/u.exec(command)?.[1] ?? '');

const dirArgOf = (command) => unquote(/--dir\s+(\S+)/u.exec(command)?.[1] ?? '');

function recordStore(project, storeDir) {
  const dir = join(project, 'node_modules');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, '.modules.yaml'),
    `${JSON.stringify({ hoistedDependencies: {}, storeDir, virtualStoreDir: '.pnpm', packageManager: 'pnpm@10.32.1' }, null, 2)}\n`,
    'utf8',
  );
}

async function realRun() {
  const shell = createRealShell(await loadHost(), { kind: SHELL_KIND });
  return async (command) => {
    const done = await shell.execute(shell.resolve({ command }));
    const result = await done.result();
    const detail = `${result.stdout.text}\n${result.stderr.text}`.trim();
    return { ok: result.exitCode === 0 && result.timedOut !== true, detail };
  };
}

async function storePinRound(runtime) {
  const root = join(WORK, 'root');
  process.env.DSH_WORKBENCH_HOME = root;
  const toolchain = join(root, 'opencli', 'toolchain');
  const recorded = join(WORK, 'recorded-store');
  recordStore(toolchain, recorded);
  const command = runtime.isolatedInstallCommand();
  const foreign = join(WORK, 'npm-cache');
  recordStore(toolchain, foreign);
  const afterForeign = runtime.isolatedInstallCommand();
  apply(
    storePinVerdict({
      commandStore: storeArgOf(command),
      commandDir: dirArgOf(command),
      expectedDir: runtime.toolchainDir(),
      afterForeignStore: storeArgOf(afterForeign),
    }),
  );
}

async function danglingRound(runtime) {
  const root = join(WORK, 'root-dangling');
  process.env.DSH_WORKBENCH_HOME = root;
  const opencli = runtime.toolchainOpencliDir();
  mkdirSync(join(opencli, '..'), { recursive: true });
  symlinkSync(join(WORK, 'not-installed'), opencli, 'junction');
  const linkExists = existsSync(opencli);
  const linkPkgExists = existsSync(join(opencli, 'package.json'));
  rmSync(opencli, { recursive: true, force: true });
  mkdirSync(opencli, { recursive: true });
  writeFileSync(join(opencli, 'package.json'), '{}\n', 'utf8');
  const realPkgExists = existsSync(join(opencli, 'package.json')) === true;
  apply(danglingVerdict({ linkExists, linkPkgExists, realPkgExists }));
}

function pinPnpmForWork() {
  const root = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
  const pinned = String(root.packageManager ?? '').replace(/^pnpm@/u, '');
  if (pinned === '') return;
  writeFileSync(
    join(WORK, 'package.json'),
    `${JSON.stringify({ name: 'runtime-heal-work', private: true, packageManager: `pnpm@${pinned}` }, null, 2)}\n`,
    'utf8',
  );
}

async function reachabilityRound() {
  pinPnpmForWork();
  const version = await pnpm(['--version'], { cwd: WORK });
  const raw = String(version.stdout).trim();
  const major = semver.valid(raw) === null ? Number.NaN : semver.major(raw);
  process.stdout.write(`pnpm=${String(version.stdout).trim()} · platform=${process.platform}\n`);
  apply(reachabilityVerdict({ major }));
  return major === 10;
}

async function packFixture() {
  const dir = join(WORK, 'fixture');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify({ name: FIXTURE, version: FIXTURE_VERSION })}\n`,
    'utf8',
  );
  const packed = await pnpm(['pack', '--pack-destination', WORK], { cwd: dir });
  const exists = existsSync(FIXTURE_TGZ);
  apply(packedVerdict({ exists, exitCode: packed.exitCode }));
  return exists;
}

async function productHealRound(runtime, probe, sharedHost) {
  const root = join(WORK, 'root-heal');
  process.env.DSH_WORKBENCH_HOME = root;
  const toolchain = runtime.toolchainDir();
  mkdirSync(toolchain, { recursive: true });
  const storeA = join(WORK, 'heal-store-a');
  const storeB = join(WORK, 'heal-store-b');
  const seeded = await pnpm(['add', '--dir', toolchain, FIXTURE_TGZ, '--store-dir', storeA], { cwd: WORK });
  apply(
    seededVerdict({
      exitCode: seeded.exitCode,
      modulesExists: existsSync(join(toolchain, 'node_modules', '.modules.yaml')),
    }),
  );

  const run = await realRun();
  const details = [];
  const installCommand = (dir) =>
    `pnpm add --dir ${sharedHost.quoteShellArg(dir)} ${sharedHost.quoteShellArg(FIXTURE_TGZ)} --store-dir ${sharedHost.quoteShellArg(storeB)}`;
  let attempts = 0;
  const deps = {
    liveDir: toolchain,
    command: installCommand,
    run: async (command) => {
      attempts += 1;
      const result = await run(command);
      details.push(result.detail);
      return result;
    },
    ready: (dir) => existsSync(join(dir, 'node_modules', '@jackwener', 'opencli', 'package.json')),
    describe: (dir) => dir,
    log: (message) => process.stdout.write(`${message}\n`),
  };

  const real = (input) => {
    try {
      return realpathSync.native(input);
    } catch {
      return input;
    }
  };
  const flat = (input) => real(input).replaceAll('\\', '/').toLowerCase();
  const samePath = (value, expected) => flat(value).startsWith(flat(expected));
  const recordedStoreOf = (project) => {
    const file = join(project, 'node_modules', '.modules.yaml');
    if (!existsSync(file)) return '';
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return typeof parsed.storeDir === 'string' ? parsed.storeDir : '';
  };
  const storeAfter = () => recordedStoreOf(toolchain);
  const prevSiblings = () =>
    existsSync(dirname(toolchain))
      ? readdirSync(dirname(toolchain)).filter((entry) => entry.startsWith(`${basename(toolchain)}.prev-`)).length
      : 0;

  const outcome = await probe.installIsolatedRuntime(deps);

  const dump = (label, dir) => {
    const list = existsSync(dir) ? readdirSync(dir).sort().join(', ') : '(不存在)';
    process.stdout.write(`heal 现场 ${label}: ${dir}\n  → ${list}\n`);
  };
  dump('live(toolchain)', toolchain);
  dump('live/node_modules', join(toolchain, 'node_modules'));
  const modulesFile = join(toolchain, 'node_modules', '.modules.yaml');
  process.stdout.write(
    `  modules.yaml=${existsSync(modulesFile) ? readFileSync(modulesFile, 'utf8').replaceAll('\n', ' | ').slice(0, 320) : '(没有)'}\n`,
  );
  process.stdout.write(
    `  ready.json=${String(existsSync(join(toolchain, '.ready.json')))} · opencliDir=${runtime.toolchainOpencliDir()} · opencli=${String(existsSync(join(runtime.toolchainOpencliDir(), 'package.json')))} · 同一条=${String(toolchain === dirname(dirname(dirname(runtime.toolchainOpencliDir()))))}\n`,
  );
  for (const entry of readdirSync(dirname(toolchain)).sort()) {
    if (!entry.startsWith(`${basename(toolchain)}.`)) continue;
    const inner = join(dirname(toolchain), entry);
    process.stdout.write(`  旁支 ${entry}: ${readdirSync(inner).sort().join(', ')}\n`);
  }

  const storeAfterValue = storeAfter();
  const firstFacts = {
    ok: outcome.ok,
    attempts,
    firstDetail: details[0],
    prevCount: prevSiblings(),
    storeAfter: storeAfterValue,
    storeB,
    storeMatches: samePath(storeAfterValue, storeB),
    opencliPkgExists: existsSync(join(runtime.toolchainOpencliDir(), 'package.json')),
    toolchainOpencliDir: runtime.toolchainOpencliDir(),
  };

  let failFirst = true;
  let retried = 0;
  const retryOutcome = await probe.installIsolatedRuntime({
    ...deps,
    run: async (command) => {
      retried += 1;
      if (failFirst) {
        failFirst = false;
        return { ok: false, detail: 'ERR_PNPM_UNEXPECTED_STORE Expected store-dir /old, got /new', stdout: '', stderr: '' };
      }
      return run(command);
    },
  });

  apply(
    productHealVerdict({
      ...firstFacts,
      retryOk: retryOutcome.ok,
      retryReinstalled: retryOutcome.reinstalled,
      retried,
    }),
  );
}

const BUNDLE = '@dsh-workbench/core';

function profileWithBundles(profileDir, manifest) {
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return join(profileDir, 'package.json');
}

async function bundleRowRound(sharedHost) {
  const profileDir = join(WORK, 'bundle-profile', 'profiles', 'workbench');
  const deps = { [BUNDLE]: '1.2.3-beta.2' };
  const only = (bundles) => ({ name: 'workbench', private: true, type: 'module', dependencies: deps, dsh: { profile: { bundles } } });

  const file = profileWithBundles(profileDir, only(['@deepseek-ai/dsh-base']));
  const first = sharedHost.ensureProfileBundle(profileDir);
  const after = readFileSync(file, 'utf8');
  const second = sharedHost.ensureProfileBundle(profileDir);
  const afterSame = readFileSync(file, 'utf8') === after;

  profileWithBundles(profileDir, { name: 'workbench', private: true, type: 'module', dependencies: {}, dsh: { profile: { bundles: [] } } });
  const before = readFileSync(file, 'utf8');
  const refused = sharedHost.ensureProfileBundle(profileDir);
  const refusedSame = readFileSync(file, 'utf8') === before;

  writeFileSync(file, '{ 不是 JSON\n', 'utf8');
  const broken = readFileSync(file, 'utf8');
  const unreadable = sharedHost.ensureProfileBundle(profileDir);
  const unreadableSame = readFileSync(file, 'utf8') === broken;
  apply(
    bundleRowVerdict({
      bundle: BUNDLE,
      firstRepaired: first.repaired,
      firstSelected: first.selected,
      firstBundles: first.bundles,
      secondRepaired: second.repaired,
      afterSame,
      refused: refused.refusal,
      refusedSame,
      unreadable: unreadable.refusal,
      unreadableSame,
    }),
  );
}

async function installPreflight() {
  const dir = join(WORK, 'preflight');
  const store = join(WORK, 'preflight-store');
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const result = await pnpm(['add', '--dir', dir, FIXTURE_TGZ, '--store-dir', store], { cwd: WORK });
    const installed = existsSync(join(dir, 'node_modules', ...FIXTURE.split('/'), 'package.json'));
    if (result.exitCode === 0 && installed) {
      const note = attempt === 1 ? '第 1 次成功' : '第 2 次成功（首次因环境不稳定失败）';
      process.stdout.write(`pnpm 前置安装：${note}\n`);
      return { ok: true, note };
    }
    process.stdout.write(`pnpm 前置安装第 ${String(attempt)} 次失败：${String(result.stderr).slice(-400)}\n`);
  }
  return { ok: false, note: '两次均安装失败：这台机器上的 pnpm 无法运行' };
}

async function packAndHeal(runtime, probe, sharedHost) {
  if (!(await packFixture())) return;
  if (!(await reachabilityRound())) return;
  const preflight = await installPreflight();
  apply(preflightVerdict({ ok: preflight.ok, note: preflight.note }));
  if (!preflight.ok) return;
  await productHealRound(runtime, probe, sharedHost);
}

try {
  process.stdout.write(`隔离运行时自愈冒烟：${process.platform} · node=${process.version}\n`);
  const runtime = await loadRuntime();
  const probe = await loadProbe();
  const sharedHost = await loadSharedHost();
  await storePinRound(runtime);
  await danglingRound(runtime);
  await packAndHeal(runtime, probe, sharedHost);
  await bundleRowRound(sharedHost);
} finally {
  rmSync(WORK, { recursive: true, force: true });
}

finish();
