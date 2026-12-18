import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import type { SupplyPort } from '@dsh-workbench/shared/host';
import { createRunLogStore } from '@/shared/api/host/diag/run-log';
import { createInstallRunner } from '../model/market-install/market-install-run';
import { fakeSeamOf } from './seam-fake';

const ROOT = '/tmp/wb-install-run-runtime';
const SCRATCH = mkdtempSync(join(tmpdir(), 'wb-install-run-'));

afterAll(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
});

const TARGET = join(SCRATCH, 'p');

const SUPPLY = {
  modules: { isolatedRoot: () => ROOT, isolatedHome: () => `${ROOT}-home` },
} as unknown as SupplyPort;

function runnerWith(replies: Parameters<typeof createFakeShell>[0], seam?: ReturnType<typeof fakeSeamOf>) {
  const fake = createFakeShell(replies);
  return {
    fake,
    runner: createInstallRunner({ seam: seam ?? fakeSeamOf(fake.shell), supply: SUPPLY }),
  };
}

describe('createInstallRunner', () => {
  it('★ 一条命令就是一步计划：命令原样进执行缝，退出码 0 即成功', async () => {
    const { fake, runner } = runnerWith([{}]);
    await runner.run("'opencli' plugin install '/opt/plugin'");
    expect(fake.commands()).toEqual(["'opencli' plugin install '/opt/plugin'"]);
  });

  it('★ 慢命令旋钮：设了就先等，再跑同一条命令', async () => {
    vi.stubEnv('DSH_WB_SLOW_COMMAND_MS', '20');
    try {
      const { fake, runner } = runnerWith([{}]);
      const startedAt = Date.now();
      await runner.run("'opencli' plugin install '/opt/plugin'");
      expect(Date.now() - startedAt).toBeGreaterThanOrEqual(10);
      expect(fake.commands()).toEqual(["'opencli' plugin install '/opt/plugin'"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('★ 没有执行缝就直说：装 / 卸做不了（不是静默成功）', async () => {
    const runner = createInstallRunner({ supply: SUPPLY });
    await expect(runner.run(`pnpm add --dir ${TARGET} x`)).rejects.toThrow(/没有 shell 服务/);
  });

  it('★ 非零退出转成安装诊断：退出码在界面上，原文进 detail', async () => {
    const { runner } = runnerWith([{ exitCode: 3, stderr: 'EACCES: permission denied' }]);
    const failure = await runner.run(`pnpm add --dir ${TARGET} x`).then(
      () => undefined,
      (error: unknown) => error as Error & { detail?: string },
    );
    expect(failure?.message).toContain('退出码 3');
    expect(failure?.message).not.toContain('EACCES');
    expect(failure?.detail).toContain('EACCES');
  });

  it('★ optional 的命令非零退出不算失败，计划照旧往下走', async () => {
    const { fake, runner } = runnerWith([{ exitCode: 1, stderr: 'not installed' }, {}]);
    await runner.runAll([
      { kind: 'run', line: "'opencli' plugin uninstall 'demo'", optional: true },
      { kind: 'run', line: "'opencli' plugin install '/opt/demo'" },
    ]);
    expect(fake.commands()).toEqual(["'opencli' plugin uninstall 'demo'", "'opencli' plugin install '/opt/demo'"]);
  });

  it('★ 文件步不进 shell：seam 只收到命令步，目录真被建出来', async () => {
    const { fake, runner } = runnerWith([{}]);
    const dir = join(SCRATCH, 'created', 'nested');
    await runner.runAll([
      { kind: 'mkdir', path: dir },
      { kind: 'run', line: `pnpm add --dir ${TARGET} x` },
    ]);
    expect(fake.commands()).toEqual([`pnpm add --dir ${TARGET} x`]);
    expect(existsSync(dir)).toBe(true);
  });

  it('★ store 对不上：清掉隔离运行时那份 node_modules 再装一遍', async () => {
    const dir = join(ROOT, 'plugins-npm');
    mkdirSync(join(dir, 'node_modules'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'keep.txt'), 'x');
    const { fake, runner } = runnerWith([
      { exitCode: 1, stderr: 'ERR_PNPM_UNEXPECTED_STORE  Unexpected store location' },
      {},
    ]);

    await runner.runAll([{ kind: 'run', line: `pnpm add --dir '${dir}' x` }]);

    expect(fake.commands()).toHaveLength(2);
    expect(existsSync(join(dir, 'node_modules'))).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it('★ store 对不上但不在隔离运行时里 → 不替人清 node_modules', async () => {
    const { fake, runner } = runnerWith([
      { exitCode: 1, stderr: 'ERR_PNPM_UNEXPECTED_STORE  Unexpected store location' },
    ]);

    await expect(runner.runAll([{ kind: 'run', line: `pnpm add --dir '${TARGET}' x` }])).rejects.toThrow(
      /UNEXPECTED_STORE|安装/,
    );
    expect(fake.commands()).toHaveLength(1);
  });

  it('★ 计划步进进度按步报告：done 从 0 递增到 total', async () => {
    const { runner } = runnerWith([{}, {}]);
    const seen: { done: number; total: number; stage: string; action?: string }[] = [];
    const dir = join(SCRATCH, 'progress', 'a');

    await runner.runAll(
      [
        { kind: 'mkdir', path: dir },
        { kind: 'run', line: `pnpm add --dir ${TARGET} x` },
        { kind: 'link', target: dir, path: join(SCRATCH, 'progress', 'b') },
      ],
      {
        report: (progress) => {
          seen.push({
            done: progress.done,
            total: progress.total,
            stage: progress.stage,
            ...(progress.action === undefined ? {} : { action: progress.action }),
          });
        },
      },
    );

    expect(seen).toEqual([
      { done: 0, total: 3, stage: 'prepare', action: 'prepare-dir' },
      { done: 1, total: 3, stage: 'prepare', action: 'prepare-dir' },
      { done: 1, total: 3, stage: 'execute', action: 'install-deps' },
      { done: 2, total: 3, stage: 'execute', action: 'install-deps' },
      { done: 2, total: 3, stage: 'link', action: 'link' },
      { done: 3, total: 3, stage: 'link', action: 'link' },
    ]);
  });

  it('★ 执行缝自己抛的错不被 optional 吞掉（沙箱拒绝要冒出去）', async () => {
    const { runner } = runnerWith([{ failWith: new Error('sandbox-denied') }]);
    await expect(runner.runAll([{ kind: 'run', line: `pnpm add --dir ${TARGET} x`, optional: true }])).rejects.toThrow(
      'sandbox-denied',
    );
  });

  it('★ 运行日志：命令、输出与退出码落在同一份；失败那一步的原文也在', async () => {
    const dir = join(SCRATCH, 'runs');
    const store = createRunLogStore({ dir });
    const fake = createFakeShell([
      { stdout: 'added 1 package\n' },
      { exitCode: 2, stderr: 'EACCES: permission denied\n' },
    ]);
    const runner = createInstallRunner({ seam: fakeSeamOf(fake.shell), supply: SUPPLY, runLog: store });

    await runner.run(`pnpm add --dir '${TARGET}' a`);
    await expect(runner.run(`pnpm add --dir '${TARGET}' b`)).rejects.toThrow();

    const files = store.list();
    expect(files).toHaveLength(2);
    const failed = store.read(files[0]?.name ?? '');
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    expect(failed.lines.join('\n')).toContain(`# > pnpm add --dir '${TARGET}' b`);
    expect(failed.lines.join('\n')).toContain('EACCES: permission denied');
    expect(failed.lines.join('\n')).toContain('# 失败');
  });
});
