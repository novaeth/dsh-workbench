import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execa } from 'execa';
import { PWSH_PREAMBLE, SHELL_KIND, createRealShell, createReporter, loadHost } from './harness.mjs';
import {
  appendVerdict,
  argvRoundTripVerdict,
  callOperatorVerdict,
  pwshArgvRoundTripVerdict,
  spacedPathVerdict,
  timeoutVerdict,
} from './decisions/platform-shell.mjs';

const host = await loadHost();
const KIND = SHELL_KIND;
const WORK = mkdtempSync(join(tmpdir(), 'dsh-platform-smoke-'));
const { bad, check, finish } = createReporter();

const realShell = createRealShell(host);

const seam = host.createSeam({
  shell: realShell,
  runtimeRoot: join(WORK, 'runtime'),
  ceiling: 'workspace-write',
});

const probe = join(WORK, 'probe.mjs');
writeFileSync(probe, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');

const HOSTILE = [
  ['plain'],
  ['two words'],
  ["it's"],
  ['say "hi"'],
  ['$HOME', '$PATH', '$' + '{X}'],
  ['%PATH%', '%USERPROFILE%'],
  ['C:\\tmp\\a b\\c.txt'],
  ['a&b|c>d<e;f'],
  ['(paren)', 'back\\slash'],
  ['*', '?', '~'],
  ['#hash', '-flag', '--x=y'],
  ['中文·汉字', 'emoji😀'],
  ['', '  ', '\t'],
  ['{a}','[b]','$()','`cmd`'],
];

async function rendererRoundTrip() {
  for (const args of HOSTILE) {
    const shown = JSON.stringify(args);
    const out = await seam.run({
      argv: [process.execPath, probe, ...args],
      intent: host.productWrite(),
      timeoutMs: 20000,
    });
    const verdict = argvRoundTripVerdict({ args, exitCode: out.exitCode, stdout: out.stdout, stderr: out.stderr });
    if (verdict.bad) bad(`argv 往返 ${shown}`, verdict.detail);
    else check(`argv 往返 ${shown}`, verdict.ok, verdict.detail);
  }
}

function rendererCallOperator() {
  const quoted = "'C:/a b/tool' 'x y'";
  const pwshInvocation = host.invocationOf('pwsh', quoted);
  const bashInvocation = host.invocationOf('bash', 'echo hi');
  for (const item of callOperatorVerdict({
    pwshQuoted: host.callOperatorOf('pwsh', quoted),
    pwshPlain: host.callOperatorOf('pwsh', 'node x'),
    bashQuoted: host.callOperatorOf('bash', quoted),
    pwshInvocation,
    pwshQuotedLine: host.quotedLineOf(pwshInvocation),
    bashInvocation,
  })) {
    check(item.name, item.ok, item.detail ?? '');
  }
}

async function pwshRoundTrip() {
  const probeRun = await execa('pwsh', ['-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.Major'], {
    reject: false,
    timeout: 20000,
    windowsHide: true,
  });
  if (probeRun.failed) {
    process.stdout.write('⏭ 这台机器上没有 pwsh，跳过 win32 引号往返\n');
    return;
  }
  for (const args of HOSTILE) {
    const shown = JSON.stringify(args);
    const rendered = host.callOperatorOf('pwsh', host.quotedArgvLine([process.execPath, probe, ...args], 'win32'));
    const done = await execa('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `${PWSH_PREAMBLE}${rendered}`], {
      reject: false,
      timeout: 30000,
      windowsHide: true,
      stripFinalNewline: false,
      maxBuffer: 8 * 1024 * 1024,
    });
    const verdict = pwshArgvRoundTripVerdict({
      args,
      exitCode: done.exitCode,
      stdout: done.stdout,
      stderr: done.stderr,
      rendered,
    });
    if (verdict.bad) bad(`win32 引号往返 ${shown}`, verdict.detail);
    else check(`win32 引号往返 ${shown}`, verdict.ok, verdict.detail);
  }
}

async function spacedPath() {
  const dir = join(WORK, 'dir with space');
  mkdirSync(dir, { recursive: true });
  const script = join(dir, 'probe.mjs');
  writeFileSync(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
  const out = await seam.run({
    argv: [process.execPath, script, 'a b', "c'd"],
    intent: host.productWrite(),
    timeoutMs: 20000,
  });
  let got;
  try {
    got = JSON.parse(out.stdout.trim());
  } catch {
    got = [];
  }
  const verdict = spacedPathVerdict({ exitCode: out.exitCode, got, stderr: out.stderr });
  check(verdict.name, verdict.ok, verdict.detail);
}

async function timeoutKill() {
  const started = Date.now();
  const out = await seam.run({
    argv: [process.execPath, '-e', 'setTimeout(() => {}, 60000)'],
    intent: host.productWrite(),
    timeoutMs: 900,
  });
  const spent = Date.now() - started;
  const verdict = timeoutVerdict({ timedOut: out.timedOut, spent });
  check(verdict.name, verdict.ok, verdict.detail);
}

function appendAndRead() {
  const file = join(WORK, 'capture', 'rec-demo.jsonl');
  host.writeTextFile(file, '');
  host.appendTextFile(file, '{"entries":[{"url":"https://a.test/接口"}]}\n');
  host.appendTextFile(file, '{"entries":[{"url":"https://a.test/b"}]}\n');
  const text = readFileSync(file, 'utf8');
  for (const item of appendVerdict({ text })) check(item.name, item.ok, item.detail);
}

try {
  process.stdout.write(`平台冒烟：${process.platform} · shell=${KIND} · node=${process.version}\n`);
  await rendererRoundTrip();
  rendererCallOperator();
  await pwshRoundTrip();
  await spacedPath();
  await timeoutKill();
  appendAndRead();
} finally {
  rmSync(WORK, { recursive: true, force: true });
}

finish();
