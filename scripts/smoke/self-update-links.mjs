import { execa } from 'execa';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createReporter } from './harness.mjs';
import { linksVerdict } from './decisions/self-update-links.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const probe = await import(pathToFileURL(join(ROOT, 'packages', 'adapter-probe', 'dist', 'index.js')).href);
const { check, finish } = createReporter();

const PACKAGES = probe.SELF_UPDATE_PACKAGES;
const CORE = '@dsh-workbench/core';
const OLD = '1.2.3-beta.2';
const NEW = '1.2.3-beta.3';
const NEWER = '1.2.3-beta.4';
const BAD = '1.2.3-beta.5';

function realMarkerStamps() {
  const real = join(homedir(), '.dsh', 'workbench');
  return ['self-update.json', 'self-update-boot.json'].map((name) => {
    const file = join(real, name);
    return existsSync(file) ? String(statSync(file).mtimeMs) : 'missing';
  });
}

const beforeReal = realMarkerStamps();
const WORK = mkdtempSync(join(tmpdir(), 'dsh-self-update-links-'));
const BOOT_OFFSET_MS = 1000;
const HOME = join(WORK, 'dsh-home');
const BIN = join(WORK, 'bin');
const SHIM_LOG = join(BIN, 'pnpm-log.jsonl');
process.env.DSH_HOME = HOME;
process.env.DSH_WORKBENCH_HOME = join(HOME, 'workbench');

const PROFILE_DIR = join(HOME, 'profiles', 'workbench');
const paths = probe.selfUpdatePaths();
const shimBody = join(BIN, 'pnpm.mjs');

function packageFiles(dir, version, { complete = true } = {}) {
  for (const pkg of PACKAGES) {
    const into = join(dir, 'node_modules', pkg);
    mkdirSync(into, { recursive: true });
    writeFileSync(join(into, 'package.json'), JSON.stringify({ name: pkg, version }));
    if (!complete) continue;
    for (const artifact of ['client.js', 'dist/client/index.js', 'dist/host/index.js']) {
      mkdirSync(dirname(join(into, artifact)), { recursive: true });
      writeFileSync(join(into, artifact), `export const ${'artifact'} = 1;\n`);
    }
  }
}

function writeShim() {
  mkdirSync(BIN, { recursive: true });
  writeFileSync(
    `${shimBody}`,
    [
      "import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';",
      "import { dirname, join } from 'node:path';",
      "import { fileURLToPath } from 'node:url';",
      '',
      "const LOG = fileURLToPath(new URL('./pnpm-log.jsonl', import.meta.url));",
      'const argv = process.argv.slice(2);',
      "const at = (dir, version, complete) => {",
      "  for (const pkg of JSON.parse(process.env.WB_LINKS_PACKAGES)) {",
      "    const into = join(dir, 'node_modules', pkg);",
      '    mkdirSync(into, { recursive: true });',
      "    writeFileSync(join(into, 'package.json'), JSON.stringify({ name: pkg, version }));",
      '    if (!complete) continue;',
      "    for (const artifact of ['client.js', 'dist/client/index.js', 'dist/host/index.js']) {",
      '      mkdirSync(dirname(join(into, artifact)), { recursive: true });',
      "      writeFileSync(join(into, artifact), 'export const artifact = 1;\\n');",
      '    }',
      '  }',
      '};',
      'const dir = argv[argv.indexOf("--dir") + 1] ?? "";',
      "appendFileSync(LOG, JSON.stringify({ argv, dir }) + '\\n');",
      'at(dir, process.env.WB_LINKS_VERSION, process.env.WB_LINKS_COMPLETE === "1");',
      '',
    ].join('\n'),
  );
}

function installCalls() {
  if (!existsSync(SHIM_LOG)) return [];
  return readFileSync(SHIM_LOG, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

function clearInstallCalls() {
  rmSync(SHIM_LOG, { force: true });
}

function realDirEntries() {
  return PACKAGES.filter((pkg) => {
    const link = join(PROFILE_DIR, 'node_modules', pkg);
    if (!existsSync(link)) return false;
    return lstatSync(link).isSymbolicLink() === false;
  });
}

function linkedTo(version) {
  const base = realpathSync(join(paths.versionsDir, version));
  return PACKAGES.every((pkg) => {
    const link = join(PROFILE_DIR, 'node_modules', pkg);
    if (!existsSync(link)) return false;
    if (lstatSync(link).isSymbolicLink() === false) return false;
    return realpathSync(link).startsWith(base);
  });
}

function marker() {
  return JSON.parse(readFileSync(paths.marker, 'utf8'));
}

function bundlesHasRow() {
  const manifest = JSON.parse(readFileSync(join(PROFILE_DIR, 'package.json'), 'utf8'));
  return (manifest.dsh?.profile?.bundles ?? []).includes(CORE);
}

function fingerprint(version) {
  const dir = join(paths.versionsDir, version);
  const info = statSync(dir);
  return `${String(info.ino)}:${String(info.mtimeMs)}`;
}

async function update(from, to, options) {
  const request = { dshHome: HOME, profile: 'workbench', pkg: CORE, from, to, pinned: true };
  const plan = probe.planSelfUpdate(request, new Date(), {
    at: new Date().toISOString(),
    bootWindowMs: options.bootWindowMs,
    bootGraceMs: 0,
    bootPollMs: 0,
  });
  mkdirSync(paths.dir, { recursive: true });
  const steps = {
    ...plan.steps,
    steps: plan.steps.steps.map((step) =>
      step.kind === 'install'
        ? {
            ...step,
            file: process.execPath,
            args: [shimBody, ...step.args],
            env: {
              ...step.env,
              WB_LINKS_PACKAGES: JSON.stringify(PACKAGES),
              WB_LINKS_VERSION: to,
              WB_LINKS_COMPLETE: options.complete === false ? '0' : '1',
            },
          }
        : step,
    ),
  };
  writeFileSync(plan.planFile, `${JSON.stringify(steps, null, 2)}\n`);
  writeFileSync(paths.marker, `${JSON.stringify(plan.marker)}\n`);
  return execa(plan.command.file, plan.command.args, { reject: false, stdio: 'pipe' });
}

writeShim();
mkdirSync(join(PROFILE_DIR, 'node_modules', '@dsh-workbench'), { recursive: true });
writeFileSync(
  join(PROFILE_DIR, 'package.json'),
  JSON.stringify({
    name: 'workbench',
    private: true,
    type: 'module',
    dependencies: { [CORE]: OLD },
    dsh: { profile: { bundles: [CORE] } },
  }),
);
for (const pkg of PACKAGES) {
  const into = join(PROFILE_DIR, 'node_modules', pkg);
  mkdirSync(into, { recursive: true });
  writeFileSync(join(into, 'package.json'), JSON.stringify({ name: pkg, version: OLD }));
}
packageFiles(join(paths.versionsDir, OLD), OLD);

const oldFingerprint = fingerprint(OLD);

const facts = {};

clearInstallCalls();
await update(OLD, NEW, { bootWindowMs: 0 });
facts.migration = {
  linkedNew: linkedTo(NEW),
  realDirCount: realDirEntries().length,
  fingerprintOld: fingerprint(OLD),
  oldFingerprint,
  bundlesRow: bundlesHasRow(),
  marker: marker(),
  installedCore: existsSync(join(paths.versionsDir, NEW, 'node_modules', CORE, 'client.js')),
};

const newFingerprint = fingerprint(NEW);
clearInstallCalls();
await update(NEW, NEWER, { bootWindowMs: 0 });
facts.next = {
  linkedNewer: linkedTo(NEWER),
  fingerprintNew: fingerprint(NEW),
  newFingerprint,
};

const newerFingerprint = fingerprint(NEWER);
clearInstallCalls();
const badRun = await update(NEWER, BAD, { bootWindowMs: 0, complete: false });
facts.incomplete = {
  linkedNewer: linkedTo(NEWER),
  exitCode: badRun.exitCode,
  bundlesRow: bundlesHasRow(),
  marker: marker(),
  fingerprintNewer: fingerprint(NEWER),
  newerFingerprint,
  badInstalled: existsSync(join(paths.versionsDir, BAD, 'node_modules', CORE, 'client.js')),
};

clearInstallCalls();
const superseded = join(paths.versionsDir, NEWER);
writeFileSync(
  probe.selfUpdateBootFile(),
  `${JSON.stringify({ version: NEWER, at: new Date(Date.now() + BOOT_OFFSET_MS).toISOString(), pid: process.pid })}\n`,
);
await update(NEWER, BAD, { bootWindowMs: 30_000 });
const versionInstalls = installCalls().filter((call) => String(call.dir).startsWith(paths.versionsDir));
facts.rollback = {
  linkedBad: linkedTo(BAD),
  currentLinkTarget: realpathSync(join(PROFILE_DIR, 'node_modules', CORE)),
  marker: marker(),
  versionInstalls: versionInstalls.length,
  otherInstalls: installCalls().length - versionInstalls.length,
  supersededExists: existsSync(superseded),
};
const currentStamps = realMarkerStamps();
facts.home = { stampsEqual: isDeepStrictEqual(currentStamps, beforeReal), currentStamps };
for (const item of linksVerdict(facts)) check(item.name, item.ok, item.detail ?? '');

rmSync(WORK, { recursive: true, force: true });
finish();
