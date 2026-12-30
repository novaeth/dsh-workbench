import { homedir } from 'node:os';
import { join } from 'node:path';

import { FIXTURE } from './fixture.mjs';

function flagValueOf(argv, name) {
  const inline = argv.find((one) => one.startsWith(`${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  if (index === -1) return '';
  const next = argv[index + 1];
  return next === undefined || next.startsWith('--') ? '' : next;
}

export function parseProbeConfig({
  argv = process.argv.slice(2),
  env = process.env,
  cwd = process.cwd(),
  home = homedir(),
} = {}) {
  const port = argv[2] ?? '9222';
  const shot = argv[3] ?? 'desktop-smoke.png';
  const addPluginFlagged = argv.some((one) => one === '--add-plugin' || one.startsWith('--add-plugin='));
  const addPluginSpec = (
    flagValueOf(argv, '--add-plugin') ||
    (addPluginFlagged ? (env.DESKTOP_SMOKE_PLUGIN ?? FIXTURE.plugin) : '')
  ).trim();
  const outDir = env.DESKTOP_SMOKE_OUT ?? cwd;
  const outPath = (name) => join(outDir, name);
  const prefix = shot.replace(/\.png$/u, '');
  const dshHomeDir = env.DSH_HOME?.trim() || join(env.USERPROFILE || home(), '.dsh');
  return {
    port,
    shot,
    expectWorkbench: argv.includes('--expect-workbench'),
    installViaUi: argv.includes('--install-via-ui'),
    verifyOnly: argv.includes('--verify-only'),
    selfUpdateFlow: argv.includes('--self-update'),
    addPluginFlagged,
    addPluginSpec,
    expectDiyDefault: argv.includes('--expect-diy-default'),
    disableWorkbenchFlow: argv.includes('--disable-workbench'),
    expectOfficialBoot: argv.includes('--expect-official'),
    allowHttpPage: env.DESKTOP_SMOKE_ALLOW_HTTP === '1',
    workbenchSpec: env.DESKTOP_WORKBENCH_SPEC ?? '@dsh-workbench/core',
    marketSource: env.DESKTOP_SMOKE_MARKET ?? FIXTURE.market,
    moduleName: env.DESKTOP_SMOKE_MODULE ?? FIXTURE.module,
    expectedRunningVersion: (env.DESKTOP_SMOKE_EXPECT_RUNNING_VERSION ?? '').trim(),
    deadlineAt: Date.now() + Number(env.DESKTOP_SMOKE_DEADLINE_MS ?? 720_000),
    outDir,
    outPath,
    prefix,
    probeLogFile: env.DESKTOP_SMOKE_PROBE_LOG ?? outPath(`${prefix}-probe.log`),
    dshHomeDir,
    profilePath: join(dshHomeDir, 'profiles', 'desktop'),
    extraPlugin: (env.DESKTOP_SMOKE_EXTRA_PLUGIN ?? '').trim(),
    chromeBinary: (env.DESKTOP_SMOKE_CHROME ?? '').trim(),
    chromeExtension: (env.DESKTOP_SMOKE_EXTENSION ?? '').trim(),
    runnerTemp: env.RUNNER_TEMP ?? '',
    opencliBin: (env.DESKTOP_SMOKE_OPENCLI ?? '').trim(),
    nodeBin: (env.DESKTOP_SMOKE_NODE_BIN ?? '').trim(),
    envPath: env.PATH ?? '',
  };
}
