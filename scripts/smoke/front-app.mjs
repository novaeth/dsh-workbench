import { systemTimers } from '../../packages/shared/src/lib/timers.ts';
import { execa } from 'execa';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync } from 'node:fs';
import { createRealShell, createReporter, loadHost } from './harness.mjs';
import { frontAppVerdict } from './decisions/front-app.mjs';

const host = await loadHost();
const { check, finish } = createReporter();
const OS = process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux';
const WORK = mkdtempSync(join(tmpdir(), 'dsh-front-app-'));
const seam = host.createSeam({
  shell: createRealShell(host),
  runtimeRoot: join(WORK, 'runtime'),
  ceiling: 'workspace-write',
});

const LAUNCH = {
  darwin: ['open', ['-a', 'TextEdit']],
  linux: ['xterm', ['-T', 'xterm']],
  win32: ['cmd', ['/d', '/s', '/c', 'start', '""', 'notepad']],
};

function launch(file, args) {
  execa(file, args, { detached: true, stdio: 'ignore', reject: false }).nodeChildProcess?.unref?.();
}

async function run(command) {
  const result = await seam
    .run({ command, intent: host.productWrite(), timeoutMs: 30_000, bestEffort: true })
    .catch((error) => ({ exitCode: 1, stdout: '', stderr: String(error) }));
  return result;
}

function sleep(ms) {
  return new Promise((resolve) => {
    systemTimers.setTimeout(resolve, ms);
  });
}

const [launcher, launcherArgs] = LAUNCH[OS];
launch(launcher, launcherArgs);

let front;
let app;
let raw = '';
for (let attempt = 0; attempt < 15; attempt += 1) {
  await sleep(1000);
  front = await run(host.frontAppCommand(OS));
  raw = `${front.stdout}${front.stderr}`;
  app = host.frontAppOf(front.stdout, OS);
  if (app !== undefined) break;
}

const backCommand = host.bringBackCommand(String(app ?? ''), OS);
const backExitCode = backCommand === undefined ? undefined : (await run(backCommand)).exitCode;

const missing = await run(host.bringBackCommand('dsh-no-such-app-at-all', OS));
for (const item of frontAppVerdict({
  os: OS,
  app,
  exitCode: front?.exitCode,
  raw,
  backCommand,
  backExitCode,
  missingExitCode: missing.exitCode,
})) {
  check(item.name, item.ok, item.detail);
}

finish();
