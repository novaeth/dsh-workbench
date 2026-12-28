import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const launcher = fileURLToPath(new URL('../../../../../bin/seed-workshop-windows.mjs', import.meta.url));
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-seed-win-')));
  roots.push(root);
  return root;
}

function fakeShellRoot(root: string, version = '9.9.9'): string {
  const shellRoot = join(root, 'shell');
  mkdirSync(shellRoot, { recursive: true });
  writeFileSync(
    join(shellRoot, 'package.json'),
    JSON.stringify({
      version,
      devDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '1.2.3' },
    }),
    'utf8',
  );
  return shellRoot;
}

function fakePackageRoot(root: string, version = '0.2.0'): { packageRoot: string; script: string } {
  const packageRoot = join(root, 'core');
  const scripts = join(packageRoot, 'scripts');
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: '@dsh-workbench/core', version }), 'utf8');
  const script = join(scripts, 'seed-workshop.sh');
  writeFileSync(script, '', 'utf8');
  return { packageRoot, script };
}

function fakePnpm(root: string, pauseMs = 0): string {
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  const fakeScript = join(bin, 'pnpm-fake.mjs');
  writeFileSync(
    fakeScript,
    `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
if (${pauseMs} > 0) await new Promise((resolve) => setTimeout(resolve, ${pauseMs}));
appendFileSync(join(process.env.DSH_HOME, 'pnpm-calls.log'), process.cwd() + '\\n');
appendFileSync(join(process.env.DSH_HOME, 'pnpm-args.log'), process.argv.slice(2).join(' ') + '\\n');
const shell = process.env.DSH_WB_SHELL_ROOT;
const target = process.env.FAKE_PNPM_VERSION ?? JSON.parse(readFileSync(join(shell, 'package.json'), 'utf8')).version;
for (const name of ['core', 'module-tools', 'shared']) {
  const dir = join(process.cwd(), 'node_modules', '@dsh-workbench', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: target }));
}
`,
    'utf8',
  );
  if (process.platform === 'win32') {
    writeFileSync(
      join(bin, 'pnpm.cmd'),
      `@echo off\r\n"${process.execPath}" "%~dp0pnpm-fake.mjs" %*\r\n`,
      'utf8',
    );
    return bin;
  }
  const file = join(bin, 'pnpm');
  writeFileSync(
    file,
    `#!/bin/sh\nexec "${process.execPath}" "${fakeScript}" "$@"\n`,
    'utf8',
  );
  chmodSync(file, 0o755);
  return bin;
}

function envFor(root: string, shellRoot: string, bin: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DSH_HOME: root,
    DSH_WB_SHELL_ROOT: shellRoot,
    DSH_WB_PNPM: '',
    SYNC_LOCK_WAIT_SECONDS: '',
    DSH_WB_SYNC_WAIT_MS: '',
    PATH: [bin, process.env.PATH].filter(Boolean).join(delimiter),
    ...extra,
  };
}

function runLauncher(args: readonly string[], env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [launcher, ...args], { encoding: 'utf8', env });
}

function callsOf(root: string): string[] {
  return readFileSync(join(root, 'pnpm-calls.log'), 'utf8').trim().split('\n');
}

function argsOf(root: string): string[] {
  return readFileSync(join(root, 'pnpm-args.log'), 'utf8').trim().split('\n');
}

async function waitFor(condition: () => boolean, timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return true;
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  return condition();
}

describe('Windows 工坊 Node seed', () => {
  it('★ full 建骨架（含 AGENTS.md）+ 调 pnpm install，不挂 skill 软链，不依赖 bash', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { packageRoot, script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    const result = runLauncher(['full', script], env);
    expect(result.status).toBe(0);

    const diy = join(root, 'workbench', 'diy');
    const manifest = JSON.parse(readFileSync(join(diy, 'package.json'), 'utf8'));
    expect(manifest.packageManager).toBe('pnpm@10.32.1');
    expect(manifest.devDependencies['@dsh-workbench/core']).toBe('^9.9.9');
    expect(manifest.devDependencies['@deepseek-ai/dsh-client-ui-primitives']).toBe('1.2.3');
    expect(manifest.pnpm.overrides['@dsh-workbench/core']).toBe('^9.9.9');
    expect(existsSync(join(diy, 'pnpm-workspace.yaml'))).toBe(true);
    expect(existsSync(join(diy, '.npmrc'))).toBe(true);
    expect(existsSync(join(diy, 'packages'))).toBe(true);
    expect(existsSync(join(diy, 'AGENTS.md'))).toBe(true);
    expect(readFileSync(join(diy, 'AGENTS.md'), 'utf8')).toContain('# DIY 工坊 · agent 说明');
    expect(existsSync(join(diy, '.agents'))).toBe(false);
    expect(readFileSync(join(root, 'workbench', 'seed.log'), 'utf8')).toContain('建 DIY 工坊');
    expect(callsOf(root).map((one) => realpathSync(one))).toContain(realpathSync(diy));
    expect(JSON.parse(readFileSync(join(diy, '.sync.json'), 'utf8')).state).toBe('ok');
    expect(JSON.parse(readFileSync(join(diy, '.sync.json'), 'utf8')).version).toBe('9.9.9');
    expect(packageRoot).toContain('core');
  });

  it('★ full 尊重 DSH_WORKBENCH_HOME：工坊、状态、日志都落在它下面', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const custom = join(root, 'custom-workbench');
    const env = envFor(root, shellRoot, bin, { DSH_WORKBENCH_HOME: custom });

    const result = runLauncher(['full', script], env);
    expect(result.status).toBe(0);

    expect(existsSync(join(custom, 'diy', 'package.json'))).toBe(true);
    expect(existsSync(join(custom, 'seed.log'))).toBe(true);
    expect(JSON.parse(readFileSync(join(custom, 'diy', '.sync.json'), 'utf8')).state).toBe('ok');
    expect(existsSync(join(root, 'workbench', 'diy', 'package.json'))).toBe(false);
  });

  it('entry 不再建骨架，交给宿主那条 full', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const env = envFor(root, shellRoot, join(root, 'bin'));

    const result = runLauncher(['entry', script], env);
    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'workbench', 'diy', 'package.json'))).toBe(false);
  });

  it('★ 外壳版本变了，entry 立刻返回并拉起后台 sync 对齐工具链', async () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    expect(runLauncher(['full', script], env).status).toBe(0);
    writeFileSync(join(shellRoot, 'package.json'), JSON.stringify({ version: '10.0.0', devDependencies: {} }), 'utf8');

    const started = Date.now();
    const result = runLauncher(['entry', script], env);
    expect(result.status).toBe(0);
    expect(Date.now() - started).toBeLessThan(5000);

    const stateFile = join(root, 'workbench', 'diy', '.sync.json');
    const synced = await waitFor(() => {
      try {
        const state = JSON.parse(readFileSync(stateFile, 'utf8'));
        return state.state === 'ok' && state.version === '10.0.0';
      } catch {
        return false;
      }
    });
    expect(synced).toBe(true);
    const manifest = JSON.parse(readFileSync(join(root, 'workbench', 'diy', 'package.json'), 'utf8'));
    expect(manifest.devDependencies['@dsh-workbench/core']).toBe('^10.0.0');
    expect(manifest.pnpm.overrides['@dsh-workbench/core']).toBe('^10.0.0');
    expect(callsOf(root)).toHaveLength(2);
    expect(argsOf(root)).toEqual(['install --no-frozen-lockfile', 'install --no-frozen-lockfile']);
  });

  it('★ 安装期间状态只写 syncing 一次，锁目录带 target / owner / heartbeat', async () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root, 4000);
    const env = envFor(root, shellRoot, bin);
    const stateFile = join(root, 'workbench', 'diy', '.sync.json');
    const lock = join(root, 'workbench', 'diy', '.sync.lock');
    const child = spawn(process.execPath, [launcher, 'full', script], { env, stdio: 'ignore' });
    const closed = new Promise((resolveClose) => child.on('close', resolveClose));
    try {
      const sawState = await waitFor(() => existsSync(stateFile), 10_000);
      expect(sawState).toBe(true);
      const during = JSON.parse(readFileSync(stateFile, 'utf8'));
      expect(during.state).toBe('syncing');
      expect(existsSync(join(lock, 'target'))).toBe(true);
      expect(existsSync(join(lock, 'owner'))).toBe(true);
      expect(existsSync(join(lock, 'heartbeat'))).toBe(true);
      expect(readFileSync(join(lock, 'target'), 'utf8').trim()).toBe('9.9.9');
    } finally {
      await closed;
    }
    expect(JSON.parse(readFileSync(stateFile, 'utf8')).state).toBe('ok');
    expect(existsSync(lock)).toBe(false);
  });

  it('★ 另一个进程持旧格式文件锁时 sync 跳过，不并发装', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    expect(runLauncher(['full', script], env).status).toBe(0);
    writeFileSync(join(shellRoot, 'package.json'), JSON.stringify({ version: '10.0.0', devDependencies: {} }), 'utf8');
    writeFileSync(
      join(root, 'workbench', 'diy', '.sync.lock'),
      JSON.stringify({ pid: process.pid, at: new Date().toISOString() }),
      'utf8',
    );

    const result = runLauncher(['sync', script], envFor(root, shellRoot, bin, { DSH_WB_SYNC_WAIT_MS: '0' }));
    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'workbench', 'seed.log'), 'utf8')).toContain('持锁');
    expect(callsOf(root)).toHaveLength(1);
  });

  it('★ 目标相同的锁正持锁时跳过', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    expect(runLauncher(['full', script], env).status).toBe(0);
    writeFileSync(join(shellRoot, 'package.json'), JSON.stringify({ version: '10.0.0', devDependencies: {} }), 'utf8');
    const lock = join(root, 'workbench', 'diy', '.sync.lock');
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, 'target'), '10.0.0\n', 'utf8');
    writeFileSync(join(lock, 'owner'), 'other\n', 'utf8');
    writeFileSync(join(lock, 'heartbeat'), '', 'utf8');

    const result = runLauncher(['sync', script], envFor(root, shellRoot, bin, { DSH_WB_SYNC_WAIT_MS: '0' }));
    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'workbench', 'seed.log'), 'utf8')).toContain('同一代（10.0.0）的自愈正持锁');
    expect(callsOf(root)).toHaveLength(1);
  });

  it('★ 安装后重读实装版本不符 → failed，退出码不是判据', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    expect(runLauncher(['full', script], env).status).toBe(0);
    writeFileSync(join(shellRoot, 'package.json'), JSON.stringify({ version: '10.0.0', devDependencies: {} }), 'utf8');
    const result = runLauncher(['sync', script], envFor(root, shellRoot, bin, { FAKE_PNPM_VERSION: '0.0.0' }));
    expect(result.status).toBe(1);
    const state = JSON.parse(readFileSync(join(root, 'workbench', 'diy', '.sync.json'), 'utf8'));
    expect(state.state).toBe('failed');
    expect(state.reason).toContain('install 之后复核仍不同代');
    expect(existsSync(join(root, 'workbench', 'diy', '.sync.lock'))).toBe(false);
  });

  it('★ 同版本失败在 1 小时退避窗口内不重试', async () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    expect(runLauncher(['full', script], env).status).toBe(0);
    writeFileSync(join(shellRoot, 'package.json'), JSON.stringify({ version: '10.0.0', devDependencies: {} }), 'utf8');
    const stateFile = join(root, 'workbench', 'diy', '.sync.json');
    writeFileSync(
      stateFile,
      JSON.stringify({ state: 'failed', version: '10.0.0', at: new Date().toISOString() }),
      'utf8',
    );
    const before = readFileSync(stateFile, 'utf8');
    const result = runLauncher(['entry', script], env);
    expect(result.status).toBe(0);
    await new Promise((resolveWait) => setTimeout(resolveWait, 300));
    expect(callsOf(root)).toHaveLength(1);
    expect(readFileSync(stateFile, 'utf8')).toBe(before);
  });

  it('★ 仓库副本用 link: 指进本仓，而不是装源上的版本', () => {
    const root = tempRoot();
    const repo = join(root, 'repo');
    const packageRoot = join(repo, 'packages', 'core');
    const scripts = join(packageRoot, 'scripts');
    mkdirSync(scripts, { recursive: true });
    writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ version: '9.9.9' }), 'utf8');
    const script = join(scripts, 'seed-workshop.sh');
    writeFileSync(script, '', 'utf8');
    for (const name of ['module-tools', 'shared']) {
      const dir = join(repo, 'packages', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '9.9.9' }), 'utf8');
    }
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'repo' }), 'utf8');
    const bin = fakePnpm(root);
    const env = envFor(root, packageRoot, bin);

    expect(runLauncher(['full', script], env).status).toBe(0);
    const manifest = JSON.parse(readFileSync(join(root, 'workbench', 'diy', 'package.json'), 'utf8'));
    expect(manifest.devDependencies['@dsh-workbench/core']).toBe(`link:${resolve(packageRoot)}`);
    expect(manifest.devDependencies['@dsh-workbench/module-tools']).toBe(
      `link:${resolve(join(repo, 'packages', 'module-tools'))}`,
    );
    expect(manifest.pnpm.overrides['@dsh-workbench/shared']).toBe(
      `link:${resolve(join(repo, 'packages', 'shared'))}`,
    );
  });

  it('第二次 entry 不重复装依赖', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    expect(runLauncher(['full', script], env).status).toBe(0);
    expect(runLauncher(['entry', script], env).status).toBe(0);
    expect(callsOf(root)).toHaveLength(1);
  });

  it('★ skeleton 与 full 同义', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    const result = runLauncher(['skeleton', script], env);
    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'workbench', 'diy', 'package.json'))).toBe(true);
    expect(callsOf(root)).toHaveLength(1);
  });

  it('★ 未知模式在写工坊文件前拒绝，并列出可用模式', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    const { script } = fakePackageRoot(root);
    const bin = fakePnpm(root);
    const env = envFor(root, shellRoot, bin);

    const result = runLauncher(['bogus', script], env);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('bogus');
    expect(result.stderr).toContain('entry、sync、full、skeleton');
    expect(existsSync(join(root, 'workbench'))).toBe(false);
    expect(existsSync(join(root, 'pnpm-calls.log'))).toBe(false);
  });

  it('★ 无参数默认 entry（不建骨架）', () => {
    const root = tempRoot();
    const shellRoot = fakeShellRoot(root);
    fakePackageRoot(root);
    const env = envFor(root, shellRoot, join(root, 'bin'));

    const result = runLauncher([], env);
    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'workbench', 'diy', 'package.json'))).toBe(false);
  });
});
