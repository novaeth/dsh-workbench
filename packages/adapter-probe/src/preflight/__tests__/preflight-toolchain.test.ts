import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { DshShell, DshShellExecution } from '@dsh-workbench/shared/host';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createSeam } from '@dsh-workbench/shared/host';
import { createPreflight, probeDesktopToolchain, skippableNpmProbe } from '../../index.js';
import { ALL_OK } from './preflight-fixtures';

function seamFor(shell: Parameters<typeof createSeam>[0]['shell']) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}


function fakeDesktop(): string {
  const resources = mkdtempSync(join(tmpdir(), 'wb-desktop-'));
  const pnpm = join(resources, 'runtime', 'primary-runtime', 'dependencies', 'pnpm');
  mkdirSync(join(pnpm, 'bin'), { recursive: true });
  writeFileSync(join(pnpm, 'package.json'), JSON.stringify({ version: '11.28.5' }), 'utf8');
  writeFileSync(join(pnpm, 'bin', 'pnpm.cjs'), '', 'utf8');
  const node = join(resources, 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin');
  mkdirSync(node, { recursive: true });
  writeFileSync(join(node, 'node'), '', 'utf8');
  return resources;
}

function useDesktop(resources: string): () => void {
  Object.defineProperty(process.versions, 'electron', { value: '44.7.0', configurable: true, writable: true });
  const before = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
  Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true, writable: true });
  return () => {
    delete (process.versions as { electron?: string }).electron;
    if (before === undefined) delete (process as { resourcesPath?: string }).resourcesPath;
    else Object.defineProperty(process, 'resourcesPath', before);
    rmSync(resources, { recursive: true, force: true });
  };
}

function hangingShell(): DshShell {
  return {
    resolve: (request) => request,
    execute: () => new Promise<DshShellExecution>(() => {}),
  };
}

describe('Desktop 工具链步骤', () => {
  it('★ 命令没返回 → 报 stalled，不把"没装"三个字安到 node 头上', async () => {
    vi.useFakeTimers();
    try {
      const pending = probeDesktopToolchain(seamFor(hangingShell()));
      await vi.advanceTimersByTimeAsync(11_000);
      const report = await pending;

      expect(report.stalled).toBe(true);
      expect(report.ok).toBe(false);
      expect(report.nodeMissing).toBe(false);
      expect(report.detail).toContain('没有返回');
      expect(report.detail).not.toContain('不在 PATH');
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ 真实探测：node 好、npm 缺、pnpm 11 → pnpm 11 可直接用', async () => {
    const fake = createFakeShell([
      { stdout: 'v24.21.0\n' },
      { exitCode: 127, stderr: 'npm: command not found\n' },
      { stdout: '11.28.5\n' },
    ]);
    const report = await probeDesktopToolchain(seamFor(fake.shell));

    expect(report.ok).toBe(true);
    expect(report.nodeMissing).toBe(false);
    expect(report.npmMissing).toBe(true);
    expect(report.pnpmProblem).toBe(false);
    expect(report.detail).toContain('node v24.21.0');
    expect(report.detail).toContain('npm 缺');
    expect(report.detail).toContain('pnpm 11.28.5');
  });

  it('★ Desktop 自带的 pnpm 回了空话（真机：exit=1、stdout/stderr 全空）→ 落到本地那份，不判「缺」', async () => {
    vi.stubEnv('DSH_WB_PNPM', '/opt/wb/pnpm-10/node_modules/.bin/pnpm');
    const restore = useDesktop(fakeDesktop());
    try {
      const fake = createFakeShell((call) => {
        const command = String(call.command ?? '');
        if (command.includes('pnpm.cjs')) return { exitCode: 1, stdout: '', stderr: '' };
        if (command.includes('pnpm-10')) return { stdout: '10.32.1\n' };
        if (command.includes('npm')) return { exitCode: 127, stderr: 'npm: command not found' };
        return { stdout: 'v24.21.0\n' };
      });

      const report = await probeDesktopToolchain(seamFor(fake.shell));

      expect(report.pnpmProblem).toBe(false);
      expect(report.detail).toContain('10.32.1（本地）');
      expect(report.diagnostics?.some((line) => line.includes('pnpm 候选 Desktop 自带: exit=1 out=（空）'))).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      restore();
    }
  });

  it('★ Desktop 自带 pnpm 能回话 → 必须选它，不能落到本地/兜底', async () => {
    const resources = fakeDesktop();
    const restore = useDesktop(resources);
    vi.stubEnv('DSH_WB_PNPM', "'/opt/wb/pnpm-10/node_modules/.bin/pnpm'");
    try {
      const fake = createFakeShell((call) => {
        const command = String(call.command ?? '');
        if (command.includes('pnpm.cjs')) return { stdout: '11.28.5\n' };
        if (command.includes('pnpm-10')) return { exitCode: 127, stderr: 'not found' };
        if (command.includes('npm')) return { exitCode: 127, stderr: 'npm: command not found\n' };
        return { stdout: 'v24.21.0\n' };
      });

      const report = await probeDesktopToolchain(seamFor(fake.shell));

      expect(report.pnpmProblem).toBe(false);
      expect(report.detail).toContain('11.28.5（Desktop 自带）');
      expect(report.detail).not.toContain('pnpm-10');
    } finally {
      vi.unstubAllEnvs();
      restore();
    }
  });

  it('★ 每一份 pnpm 都起不来 → 才判「缺」', async () => {
    vi.stubEnv('DSH_WB_PNPM', '/opt/wb/pnpm-10/node_modules/.bin/pnpm');
    const restore = useDesktop(fakeDesktop());
    try {
      const fake = createFakeShell((call) => {
        const command = String(call.command ?? '');
        if (command.includes('pnpm')) return { exitCode: 1, stdout: '', stderr: '' };
        if (command.includes('npm')) return { exitCode: 127, stderr: 'npm: command not found' };
        return { stdout: 'v24.21.0\n' };
      });

      const report = await probeDesktopToolchain(seamFor(fake.shell));

      expect(report.pnpmProblem).toBe(true);
      expect(report.pnpmUnchecked).toBe(true);
      expect(report.detail).toContain('pnpm 没有返回任何输出');
      expect(report.detail).not.toContain('pnpm 缺');
    } finally {
      vi.unstubAllEnvs();
      restore();
    }
  });

  it('★ 没回话（空输出 + 非零）→ guidance: retry，不让人去「装 pnpm」', async () => {
    const fake = createFakeShell(ALL_OK);
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: true,
        detail: 'node v24.21.0（Desktop 自带）· npm 缺（已改用 pnpm）· pnpm 没回话（命令跑了但没有输出，判断不出能不能用）',
        nodeMissing: false,
        npmMissing: true,
        pnpmProblem: true,
        pnpmUnchecked: true,
      }),
    });

    const snapshot = await preflight.run();

    expect(snapshot.phase).toBe('failed');
    expect(snapshot.guidance).toBe('retry');
    expect(snapshot.steps.find((step) => step.id === 'toolchain')?.status).toBe('failed');
    expect(fake.calls).toHaveLength(0);
  });

  it('★ node 好、npm/pnpm 缺 → pnpm 是安装器，直接 failed', async () => {
    const fake = createFakeShell(ALL_OK);
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: true,
        detail: 'node v24.21.0（Desktop 自带）· npm 缺（已改用 pnpm）· pnpm 缺（装不了 opencli/插件/模块库）',
        nodeMissing: false,
        npmMissing: true,
        pnpmProblem: true,
      }),
    });

    const snapshot = await preflight.run();

    expect(snapshot.phase).toBe('failed');
    expect(snapshot.steps.find((step) => step.id === 'toolchain')?.status).toBe('failed');
    expect(fake.calls).toHaveLength(0);
  });

  it('★ node 缺 → toolchain=failed，一条 opencli 命令都不发', async () => {
    const fake = createFakeShell(ALL_OK);
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: false,
        detail: 'node 不在 PATH（Desktop 自带 Node 的 shim 没生效）',
        nodeMissing: true,
        npmMissing: true,
        pnpmProblem: true,
      }),
    });

    const snapshot = await preflight.run();

    expect(snapshot.phase).toBe('failed');
    expect(snapshot.steps.find((step) => step.id === 'toolchain')?.status).toBe('failed');
    expect(fake.calls).toHaveLength(0);
  });

  it('★ 命令没返回 → 停住并走 host 那档：一条 opencli 命令不发，也不提"装 Node"', async () => {
    const fake = createFakeShell(ALL_OK);
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: false,
        detail: '版本探测没有返回：node / npm / pnpm 的命令都没把结果交回来（不是没装）',
        nodeMissing: false,
        npmMissing: false,
        pnpmProblem: false,
        stalled: true,
      }),
    });

    const snapshot = await preflight.run();

    expect(snapshot.phase).toBe('failed');
    expect(snapshot.failure).toBe('host');
    expect(snapshot.guidance).toBe('host');
    expect(snapshot.steps.find((step) => step.id === 'toolchain')?.status).toBe('failed');
    expect(fake.calls).toHaveLength(0);
  });

  it('★ npm 缺、pnpm 好 → 不装本地 npm，直接放行 opencli', async () => {
    const fake = createFakeShell(ALL_OK);
    const provision = vi.fn(async () => ({ ok: true, binDir: '/tmp/npm-bin', detail: 'should not run' }));
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: true,
        detail: 'node v24 · npm 缺（已改用 pnpm）· pnpm 10.32.1',
        nodeMissing: false,
        npmMissing: true,
        pnpmProblem: false,
      }),
      provisionNpm: provision,
    });

    const snapshot = await preflight.run();

    expect(provision).not.toHaveBeenCalled();
    expect(snapshot.phase).toBe('ready');
    expect(snapshot.steps[0]?.status).toBe('ok');
  });

  it('★ pnpm 10 已存在 → 一次 provision 都不跑', async () => {
    const fake = createFakeShell(ALL_OK);
    const provision = vi.fn(async () => ({ ok: true, detail: 'should not run' }));
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: true,
        detail: 'node v24 · pnpm 10.32.1',
        nodeMissing: false,
        npmMissing: false,
        pnpmProblem: false,
      }),
      provisionPnpm: provision,
    });

    await preflight.run();

    expect(provision).not.toHaveBeenCalled();
  });

  it('★ pnpm 11 → 先 provision 本地 pnpm 10，再复探一次', async () => {
    const fake = createFakeShell(ALL_OK);
    let probes = 0;
    const provision = vi.fn(async () => ({ ok: true, binDir: '/tmp/pnpm-bin', detail: 'pnpm@10.32.1' }));
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => {
        probes += 1;
        return probes === 1
          ? { ok: true, detail: 'node v24 · pnpm 11', nodeMissing: false, npmMissing: false, pnpmProblem: true }
          : { ok: true, detail: 'node v24 · pnpm 10.32.1', nodeMissing: false, npmMissing: false, pnpmProblem: false };
      },
      provisionPnpm: provision,
    });

    const snapshot = await preflight.run();

    expect(provision).toHaveBeenCalledTimes(1);
    expect(probes).toBe(2);
    expect(snapshot.phase).toBe('ready');
    expect(snapshot.steps[0]?.status).toBe('ok');
    expect(snapshot.steps[0]?.detail).toContain('pnpm 10.32.1');
  });

  it('★ pnpm provision 失败 → 仍放行 opencli，原因留在 toolchain 里', async () => {
    const fake = createFakeShell(ALL_OK);
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: true,
        detail: 'node v24 · pnpm 11',
        nodeMissing: false,
        npmMissing: false,
        pnpmProblem: true,
      }),
      provisionPnpm: async () => ({ ok: false, detail: '网络不可用' }),
    });

    const snapshot = await preflight.run();

    expect(snapshot.phase).toBe('failed');
    expect(snapshot.steps[0]?.status).toBe('failed');
    expect(snapshot.steps[0]?.detail).toContain('本地 pnpm 10 没装成：网络不可用');
  });

  it('★ pnpm 10 已存在 → 不 provision', async () => {
    const fake = createFakeShell(ALL_OK);
    const provision = vi.fn(async () => ({ ok: true, detail: 'should not run' }));
    const preflight = createPreflight({
      seam: seamFor(fake.shell),
      probeToolchain: async () => ({
        ok: true,
        detail: 'node v24 · pnpm 10.32.1',
        nodeMissing: false,
        npmMissing: false,
        pnpmProblem: false,
      }),
      provisionPnpm: provision,
    });

    await preflight.run();

    expect(provision).not.toHaveBeenCalled();
  });
});

describe('npm 探测要不要跳过', () => {
  it('★ Desktop 自带的 node 旁边没有 npm → 不必为它多起一次 shell', () => {
    expect(
      skippableNpmProbe({ desktop: true, bundledNode: '/deps/node/bin/node', exists: () => false }),
    ).toBe(true);
  });

  it('★ 旁边有 npm、或者不是 Desktop（PATH 上可能有）→ 照常探', () => {
    expect(
      skippableNpmProbe({
        desktop: true,
        bundledNode: '/deps/node/bin/node',
        exists: (path) => path.endsWith('npm'),
      }),
    ).toBe(false);
    expect(skippableNpmProbe({ desktop: false, bundledNode: '/deps/node/bin/node' })).toBe(false);
    expect(skippableNpmProbe({ desktop: true, bundledNode: undefined })).toBe(false);
  });
});
