import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AclSandbox } from '@deepseek-ai/dsh-sandbox-windows-acl';
import type { DshShell, DshShellExecution } from '../../../api/dsh.js';
import { createSeam, type Seam } from '../run.js';
import { createUnitSeam } from '../unit-seam.js';

interface CommandResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function runPlain(file: string, args: readonly string[], cwd: string, env: Readonly<Record<string, string>>): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn(file, [...args], { cwd, env: { ...process.env, ...env }, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ exitCode: null, stdout, stderr: `${stderr}${String(error)}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout, stderr });
    });
  });
}

function deniedOf(text: string): boolean {
  return /\[sandbox: file access denied under [a-z-]+ mode\]|Access to the path .* is denied|UnauthorizedAccessException/iu.test(text);
}

function resultOf(result: CommandResult, mode: string): unknown {
  return {
    exitCode: result.exitCode,
    signal: null,
    timedOut: false,
    aborted: false,
    timeoutMs: 20_000,
    stdout: { text: result.stdout, truncated: false },
    stderr: { text: result.stderr, truncated: false },
    sandbox: { mode, denied: deniedOf(`${result.stdout}\n${result.stderr}`) },
  };
}

function writeLine(path: string): string {
  const line = `Write-Error "[sandbox: file access denied under workspace-write mode] Permission denied: '${path}'"; exit 1`;
  return `try { Set-Content -LiteralPath "${path}" -Value 'ok' -ErrorAction Stop } catch { ${line} }`;
}

const WINDOWS = process.platform === 'win32';

describe.skipIf(!WINDOWS)('Windows 真实 ACL 沙箱：工作台执行缝全场景', () => {
  let root = '';
  let runtimeRoot = '';
  let workspaceRoot = '';
  let script = '';
  let plainScript = '';
  const sandboxes = new Map<string, AclSandbox>();
  const temps: string[] = [];

  async function sandboxFor(scope: string, mode: 'workspace-write' | 'read-only'): Promise<AclSandbox> {
    const key = mode === 'read-only' ? 'read-only' : `${mode}:${scope}`;
    const cached = sandboxes.get(key);
    if (cached !== undefined) return cached;
    const acl = await import('@deepseek-ai/dsh-sandbox-windows-acl');
    if (mode === 'read-only') {
      const sandbox = new acl.AclSandbox({ writableDirs: [], tempDir: null, mode });
      await sandbox.init();
      sandboxes.set(key, sandbox);
      return sandbox;
    }
    const temp = mkdtempSync(join(tmpdir(), 'dsh-wb-acl-temp-'));
    temps.push(temp);
    const sandbox = new acl.AclSandbox({
      writableDirs: [scope],
      tempDir: temp,
      writeSid: acl.workspaceWriteSid(scope),
      tempWriteSid: acl.tempWriteSid(temp),
      mode,
    });
    await sandbox.init();
    sandboxes.set(key, sandbox);
    return sandbox;
  }

  function shellOf(): DshShell {
    return {
      resolve(request) {
        return {
          command: request.command,
          workdir: request.workdir ?? workspaceRoot,
          timeoutMs: request.timeoutMs ?? 20_000,
          onExpiry: request.onExpiry ?? 'kill',
          stdoutMaxBytes: request.stdoutMaxBytes ?? 8 * 1024 * 1024,
          ...(request.signal === undefined ? {} : { signal: request.signal }),
          ...(request.env === undefined ? {} : { env: request.env }),
          sandboxPolicy: request.sandboxPolicy,
        };
      },
      async execute(spec) {
        const policy = spec.sandboxPolicy;
        const mode = policy?.mode ?? 'danger-full-access';
        const result =
          policy === undefined || policy.mode === 'danger-full-access'
            ? await runPlain('pwsh', ['-NoProfile', '-NonInteractive', '-Command', spec.command], spec.workdir, spec.env ?? {})
            : await (async () => {
                const sandboxMode = policy.mode === 'read-only' ? 'read-only' : 'workspace-write';
                const sandbox = await sandboxFor(policy.workspaceRoot, sandboxMode);
                const child = sandbox.spawn({
                  command: 'pwsh',
                  args: ['-NoProfile', '-NonInteractive', '-Command', spec.command],
                  cwd: spec.workdir,
                });
                const settled = await child.wait();
                return {
                  exitCode: settled.exitCode,
                  stdout: settled.stdout.toString('utf8'),
                  stderr: settled.stderr.toString('utf8'),
                };
              })();
        return {
          result: async () => resultOf(result, mode),
        } as unknown as DshShellExecution;
      },
    };
  }

  function seamOf(options: { readonly win?: boolean; readonly ceiling?: 'read-only' | 'workspace-write' | 'danger-full-access' } = {}): Seam {
    return createSeam({
      shell: shellOf(),
      runtimeRoot,
      platform: 'win32',
      windowsModuleSandbox: options.win ?? true,
      ...(options.ceiling === undefined ? {} : { ceiling: options.ceiling }),
      grantOf: () => ({ mode: 'workspace-write', workspaceRoot }),
    });
  }

  function unitOf(seam: Seam) {
    return createUnitSeam({ seam, unit: 'scenario', runtimeRoot, declared: ['workspace'] });
  }

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'dsh-wb-acl-scenario-'));
    runtimeRoot = join(root, 'runtime');
    workspaceRoot = join(root, 'workspace');
    mkdirSync(runtimeRoot, { recursive: true });
    mkdirSync(workspaceRoot, { recursive: true });
    script = join(workspaceRoot, 'spawn-pipe.cjs');
    writeFileSync(
      script,
      [
        "const { spawn } = require('node:child_process');",
        "process.on('uncaughtException', (error) => { console.log('grandchild-uncaught:' + (error && (error.code || error.message))); process.exit(3); });",
        "let child;",
        "try { child = spawn(process.execPath, ['-e', 'console.log(\"grandchild-ok\")'], { stdio: 'pipe' }); } catch (error) { console.log('grandchild-throw:' + (error.code || error.message)); process.exit(3); }",
        "child.on('error', (error) => { console.log('grandchild-error:' + error.code); process.exit(3); });",
        "if (child.stdout) child.stdout.on('data', (chunk) => process.stdout.write(chunk));",
        "child.on('exit', (code) => { console.log('grandchild-exit:' + code); process.exit(code ?? 1); });",
      ].join('\n'),
    );
    plainScript = join(workspaceRoot, 'spawn-plain.cjs');
    writeFileSync(
      plainScript,
      [
        "const { spawn } = require('node:child_process');",
        "const child = spawn(process.execPath, ['-e', 'console.log(\"plain-ok\")'], { stdio: 'ignore' });",
        "child.on('error', (error) => { console.log('plain-error:' + error.code); process.exit(3); });",
        "child.on('exit', (code) => { console.log('plain-exit:' + code); process.exit(code ?? 1); });",
      ].join('\n'),
    );
    await sandboxFor(runtimeRoot, 'workspace-write');
    await sandboxFor('', 'read-only');
  }, 60_000);

  afterAll(() => {
    for (const sandbox of sandboxes.values()) sandbox.dispose();
    for (const temp of temps) rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
    if (root !== '') rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });

  it('★★ 基线：真实 ACL 沙箱里，node 内部的 pipe 子进程就是 EPERM', async () => {
    const sandbox = await sandboxFor(runtimeRoot, 'workspace-write');
    const child = sandbox.spawn({ command: process.execPath, args: [script], cwd: workspaceRoot });
    const settled = await child.wait();
    const output = settled.stdout.toString('utf8') + settled.stderr.toString('utf8');

    expect(settled.exitCode).not.toBe(0);
    expect(output).toContain('EPERM');
  });

  it('★ 产品域：允许写运行时根', async () => {
    const target = join(runtimeRoot, 'product.txt');
    const outcome = await seamOf().run({ command: writeLine(target), intent: { kind: 'product' } });

    expect(outcome.exitCode).toBe(0);
    expect(existsSync(target)).toBe(true);
  });

  it('★ 工作区域：允许写会话工作区', async () => {
    const target = join(workspaceRoot, 'workspace.txt');
    const outcome = await seamOf().run({ command: writeLine(target), intent: { kind: 'workspace' }, session: {} });

    expect(outcome.exitCode).toBe(0);
    expect(existsSync(target)).toBe(true);
  });

  it('★ 工作区域写外部路径：ACL 拒绝，bestEffort 带 denial 回来', async () => {
    const target = join(root, 'outside.txt');
    const outcome = await seamOf().run({
      command: writeLine(target),
      intent: { kind: 'workspace' },
      session: {},
      bestEffort: true,
    });

    expect(outcome.exitCode).not.toBe(0);
    expect(outcome.denial?.scope).toBe('external');
    expect(existsSync(target)).toBe(false);
  });

  it('★ 安全重试：工作区域被拒后按产品域重跑并标记 healed', async () => {
    const target = join(runtimeRoot, 'healed.txt');
    const outcome = await seamOf().run({
      command: writeLine(target),
      intent: { kind: 'workspace' },
      session: {},
      retry: 'safe',
    });

    expect(outcome.denial?.healed).toBe(true);
    expect(outcome.exitCode).toBe(0);
    expect(existsSync(target)).toBe(true);
  });

  it('★ 外部路径域：声明的目录可写', async () => {
    const external = join(root, 'external');
    mkdirSync(external, { recursive: true });
    const target = join(external, 'paths.txt');
    const outcome = await seamOf().run({ command: writeLine(target), intent: { kind: 'paths', paths: [target] } });

    expect(outcome.exitCode).toBe(0);
    expect(existsSync(target)).toBe(true);
  });

  it('★★ 模块命令 + 平台例外：具名管道子进程真的跑起来', async () => {
    const seam = seamOf({ win: true });
    const outcome = await unitOf(seam).run({ command: `node "${script}"`, scope: 'unit' });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain('grandchild-ok');
    expect(seam.facts().at(-1)).toMatchObject({
      source: 'unit',
      unit: 'scenario',
      mode: 'danger-full-access',
      reason: 'win32-unit-command',
    });
  });

  it('★★ 关掉开关：同一条模块命令仍踩具名管道（EPERM）', async () => {
    const seam = seamOf({ win: false });
    const outcome = await unitOf(seam).run({ command: `node "${script}"`, scope: 'unit' });

    expect(outcome.exitCode).not.toBe(0);
    expect(`${outcome.stdout}${outcome.stderr}`).toContain('EPERM');
  });

  it('★ 关掉开关但子进程不用管道：匿名 stdio 不受影响，仍能跑', async () => {
    const seam = seamOf({ win: false });
    const outcome = await unitOf(seam).run({ command: `node "${plainScript}"`, scope: 'unit' });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain('plain-exit:0');
  });

  it('★ 只读：模块命令也不放宽，写被拒', async () => {
    const target = join(runtimeRoot, 'read-only.txt');
    const unit = unitOf(seamOf({ ceiling: 'read-only' }));

    await expect(unit.run({ command: writeLine(target), scope: 'unit' })).rejects.toMatchObject({
      code: 'sandbox-denied',
    });
    expect(existsSync(target)).toBe(false);
  });

  it('★ 已知边界：宿主自己的命令仍会踩具名管道；上游修复后这里会红', async () => {
    const outcome = await seamOf().run({ command: `node "${script}"`, intent: { kind: 'product' } });

    expect(outcome.exitCode).not.toBe(0);
    expect(`${outcome.stdout}${outcome.stderr}`).toContain('EPERM');
  });

  it('★ 部署完全权限：宿主命令不再受沙箱，管道子进程可跑', async () => {
    const outcome = await seamOf({ ceiling: 'danger-full-access' }).run({
      command: `node "${script}"`,
      intent: { kind: 'product' },
    });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain('grandchild-ok');
  });
});
