import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../../../../../../', import.meta.url));
const coreDir = join(repoRoot, 'packages', 'core');
const sharedDir = join(repoRoot, 'packages', 'shared');
const seedScript = join(coreDir, 'scripts', 'seed-workshop.sh');
const runnerScript = join(coreDir, 'scripts', 'seed-workshop-runner.mjs');
const windowsLauncher = join(coreDir, 'bin', 'seed-workshop-windows.mjs');
const bashAvailable = process.platform !== 'win32' && spawnSync('bash', ['-c', 'true']).status === 0;
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-seed-parity-')));
  roots.push(root);
  return root;
}

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      const rel = relative(dir, full);
      if (entry.isDirectory()) {
        out[`${rel}/`] = 'dir';
        walk(full);
        continue;
      }
      if (rel === '.sync.json' || rel === 'seed.log') continue;
      out[rel] = readFileSync(full, 'utf8');
    }
  };
  walk(dir);
  return out;
}

function withoutAt(state: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...state };
  delete copy['at'];
  return copy;
}

describe.skipIf(!bashAvailable)('POSIX bash 与 Node 入口共用一份世代规则', () => {
  it('★ 同一临时世界里骨架文件、.sync.json、锁形状与自定义根完全一致', () => {
    const root = tempRoot();
    const core = join(root, 'core');
    const scripts = join(core, 'scripts');
    mkdirSync(scripts, { recursive: true });
    copyFileSync(seedScript, join(scripts, 'seed-workshop.sh'));
    copyFileSync(runnerScript, join(scripts, 'seed-workshop-runner.mjs'));
    writeFileSync(join(core, 'package.json'), JSON.stringify({ name: '@dsh-workbench/core', version: '0.2.0' }), 'utf8');
    mkdirSync(join(core, 'node_modules', '@dsh-workbench'), { recursive: true });
    symlinkSync(sharedDir, join(core, 'node_modules', '@dsh-workbench', 'shared'), 'dir');
    symlinkSync(join(coreDir, 'node_modules', 'which'), join(core, 'node_modules', 'which'), 'dir');
    const script = join(scripts, 'seed-workshop.sh');
    const home = join(root, 'home');
    const workbench = join(home, 'custom-workbench');
    const shell = join(root, 'shell');
    mkdirSync(shell, { recursive: true });
    writeFileSync(
      join(shell, 'package.json'),
      JSON.stringify({
        version: '9.9.9',
        devDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '1.2.3' },
      }),
      'utf8',
    );
    const bin = join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    const pnpm = join(bin, 'pnpm');
    writeFileSync(
      pnpm,
      [
        '#!/bin/sh',
        'printf "%s\\n" "$PWD" >> "$DSH_HOME/pnpm-calls.log"',
        'for f in target owner heartbeat; do if [ -f ".sync.lock/$f" ]; then printf "%s\\n" "$f"; fi; done >> "$DSH_HOME/lock-snapshot.log"',
        'for n in core module-tools shared; do',
        '  mkdir -p "node_modules/@dsh-workbench/$n"',
        '  printf \'{"name":"@dsh-workbench/%s","version":"9.9.9"}\' "$n" > "node_modules/@dsh-workbench/$n/package.json"',
        'done',
        '',
      ].join('\n'),
      'utf8',
    );
    chmodSync(pnpm, 0o755);
    const env = {
      ...process.env,
      DSH_HOME: home,
      DSH_WORKBENCH_HOME: workbench,
      DSH_WB_SHELL_ROOT: shell,
      DSH_WB_PNPM: '',
      SYNC_LOCK_WAIT_SECONDS: '',
      DSH_WB_SYNC_WAIT_MS: '',
      DSH_WB_NODE: process.execPath,
      PATH: [bin, process.env.PATH].filter(Boolean).join(delimiter),
    };
    const first = spawnSync('bash', [script, 'full'], { cwd: root, env, encoding: 'utf8' });
    expect(first.status).toBe(0);
    const diy = join(workbench, 'diy');
    expect(existsSync(join(diy, 'package.json'))).toBe(true);
    const bashSnapshot = snapshot(diy);
    const bashState = withoutAt(JSON.parse(readFileSync(join(diy, '.sync.json'), 'utf8')));
    const bashLock = readFileSync(join(home, 'lock-snapshot.log'), 'utf8');
    expect(bashState).toMatchObject({ state: 'ok', version: '9.9.9' });
    expect(bashLock).toBe('target\nowner\nheartbeat\n');
    expect(existsSync(join(diy, '.sync.lock'))).toBe(false);

    rmSync(workbench, { recursive: true, force: true });
    rmSync(join(home, 'lock-snapshot.log'), { force: true });
    rmSync(join(home, 'pnpm-calls.log'), { force: true });
    const second = spawnSync(process.execPath, [windowsLauncher, 'full', script], { cwd: root, env, encoding: 'utf8' });
    expect(second.status).toBe(0);
    const nodeSnapshot = snapshot(diy);
    const nodeState = withoutAt(JSON.parse(readFileSync(join(diy, '.sync.json'), 'utf8')));
    const nodeLock = readFileSync(join(home, 'lock-snapshot.log'), 'utf8');

    expect(nodeSnapshot).toEqual(bashSnapshot);
    expect(nodeState).toEqual(bashState);
    expect(nodeLock).toBe(bashLock);
    expect(existsSync(join(diy, 'AGENTS.md'))).toBe(true);
    expect(readFileSync(join(diy, '.npmrc'), 'utf8')).toContain(workbench.replaceAll('\\', '/'));
  });
});
