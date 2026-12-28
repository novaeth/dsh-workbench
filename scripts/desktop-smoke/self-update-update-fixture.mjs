import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execa } from 'execa';
import { homedir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distModule, newestReleaseReady, plantCopiedVersion } from './self-update-version-tree.mjs';
import { FIXTURE } from './fixture.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CORE = '@dsh-workbench/core';
const DEFAULT_FROM = FIXTURE.updateFrom;
const CHANNELS = (
  await distModule(ROOT, 'shared', 'dist', 'contract', 'protocol', 'workbench-settings.js')
).PRERELEASE_CHANNELS;
const READY_BUDGET_MS = 300_000;

function out(line) {
  process.stdout.write(`${line}\n`);
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

async function main() {
  const askedHome = process.argv[2]?.trim() ?? '';
  const dshHome = askedHome === '' ? join(homedir(), '.dsh') : askedHome;
  if (!isAbsolute(dshHome)) {
    fail(`第一个参数要给 DSH_HOME 的绝对路径（拿到的是 ${JSON.stringify(askedHome)}）—— 空参数会被当成相对路径`);
  }
  if (dshHome === join(homedir(), '.dsh') && !(process.env.CI === 'true' || process.env.DSH_SMOKE_ALLOW_REAL_HOME === '1')) {
    fail('这一版是给 CI 用的：要往真实 ~/.dsh 里铺，得显式带上 DSH_SMOKE_ALLOW_REAL_HOME=1');
  }
  const profile = process.argv[3]?.trim() ?? '';
  if (profile === '') fail('第二个参数要给 profile 名（桌面 smoke 里是 desktop）');
  const from = process.argv[4]?.trim() || DEFAULT_FROM;
  process.env.DSH_HOME = dshHome;
  if ((process.env.DSH_WORKBENCH_HOME ?? '').trim() === '') {
    process.env.DSH_WORKBENCH_HOME = join(dshHome, 'workbench');
  }
  const profileDir = join(dshHome, 'profiles', profile);
  if (!existsSync(join(profileDir, 'package.json'))) fail(`没有这个 profile：${profileDir}`);

  const plan = await distModule(ROOT, 'adapter-probe', 'dist', 'self-update', 'self-update-plan.js');
  const bundles = await distModule(ROOT, 'shared', 'dist', 'host', 'profile', 'profile-bundles.js');
  const files = await distModule(ROOT, 'shared', 'dist', 'host', 'runtime', 'fs', 'fs-write.js');
  const markers = await distModule(ROOT, 'shared', 'dist', 'host', 'supply', 'release', 'self-update-marker.js');
  const versionOrder = await distModule(ROOT, 'shared', 'dist', 'host', 'runtime', 'version', 'version.js');
  const versionFacts = await distModule(
    ROOT,
    'shared',
    'dist',
    'host',
    'runtime',
    'version',
    'version-facts.js',
  );
  const versionApi = { ...versionOrder, ...versionFacts };
  const release = await distModule(ROOT, 'shared', 'dist', 'host', 'supply', 'release-packages.generated.js');
  const packages = plan.SELF_UPDATE_PACKAGES;
  const newest = await newestReleaseReady({
    profileDir,
    core: CORE,
    packages: release.RELEASE_PACKAGES,
    channels: CHANNELS,
    versionApi,
    budgetMs: READY_BUDGET_MS,
    log: out,
  });

  let planted;
  try {
    planted = await plantCopiedVersion({
      root: ROOT,
      dshHome,
      profile,
      version: from,
      newest,
      packages,
      core: CORE,
      log: out,
    });
  } catch (error) {
    fail(String(error?.message ?? error));
  }
  const { paths, versionDir } = planted;

  const launcher = join(
    process.env.DSH_WORKBENCH_HOME,
    'opencli',
    'bin',
    process.platform === 'win32' ? 'opencli.cmd' : 'opencli',
  );
  if (existsSync(launcher)) {
    const stopped = await execa(launcher, ['daemon', 'stop'], { reject: false, timeout: 60_000 });
    out(`daemon stop：exit=${String(stopped.exitCode)}（铺旧版本之前先把新版本的守护停掉，否则下一程会判 stale）`);
  }

  for (const pkg of packages) {
    files.linkDir(join(versionDir, 'node_modules', pkg), join(profileDir, 'node_modules', pkg));
  }
  const manifestPath = join(profileDir, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const dependencies = { ...(manifest.dependencies ?? {}) };
  for (const pkg of packages) {
    dependencies[pkg] = `link:${relative(profileDir, join(versionDir, 'node_modules', pkg)).split('\\').join('/')}`;
  }
  writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, dependencies }, null, 2)}\n`);
  const bundleCheck = bundles.ensureProfileBundle(profileDir, CORE);
  if (!bundleCheck.selected) {
    fail(`dsh.profile.bundles 里没法确认 ${CORE}（${bundleCheck.refusal ?? 'unknown'}）`);
  }

  const settingsFile = join(paths.dir, 'settings.json');
  let settings;
  try {
    settings = JSON.parse(readFileSync(settingsFile, 'utf8'));
  } catch {
    settings = {};
  }
  const kept = typeof settings === 'object' && settings !== null && !Array.isArray(settings) ? settings : {};
  files.writeJsonFile(settingsFile, { ...kept, includePrerelease: true, prereleaseChannels: CHANNELS });

  const markerRequest = { dshHome, profile, pkg: CORE, from, to: from, pinned: false };
  const markerAt = new Date().toISOString();
  files.writeJsonFile(
    paths.marker,
    markers.markerTransitionOf({
      kind: 'ok',
      marker: markers.markerTransitionOf({ kind: 'start', request: markerRequest, at: markerAt }),
      version: from,
      at: markerAt,
    }),
  );

  out(`profile=${profile}`);
  out(`version=${from}`);
  out(`versionDir=${versionDir}`);
  out(`links=${String(packages.length)}`);
  out(`settings=${settingsFile}`);
  out(`marker=${paths.marker}`);
  out(`目标=${newest}`);
}

await main();
