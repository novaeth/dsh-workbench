import { describe, expect, it, vi } from 'vitest';
import type { OpencliVersionVerdict } from '../../self-update/version/version-probe.js';
import { cliRepairOf, type CliRepairEmit, type CliRepairStepPatch } from '../cli-repair.js';

function verdict(extra: Partial<OpencliVersionVerdict> = {}): OpencliVersionVerdict {
  return { ok: true, missing: false, detail: '2.0.2', stalled: false, ...extra };
}

function trace(): {
  readonly emit: CliRepairEmit;
  readonly phases: string[];
  readonly steps: CliRepairStepPatch[];
  readonly logs: string[];
} {
  const phases: string[] = [];
  const steps: CliRepairStepPatch[] = [];
  const logs: string[] = [];
  return {
    phases,
    steps,
    logs,
    emit: {
      phase(phase) {
        phases.push(phase);
      },
      step(patch) {
        steps.push(patch);
      },
      log(line) {
        logs.push(line);
      },
    },
  };
}

const okInstall = async () => ({ ok: true, detail: 'added 1 package' });

describe('预检的 CLI 修复策略', () => {
  it('第一次就合格：只报 ok，不装也不复探', async () => {
    const probe = vi.fn(async () => verdict());
    const install = vi.fn(okInstall);
    const t = trace();
    const result = await cliRepairOf({ probe, install, npmMissing: false, installCommand: 'npm i', emit: t.emit });
    expect(result.failure).toBeUndefined();
    expect(result.keptOld).toBe(false);
    expect(result.version.detail).toBe('2.0.2');
    expect(probe).toHaveBeenCalledTimes(1);
    expect(install).not.toHaveBeenCalled();
    expect(t.phases).toEqual([]);
    expect(t.steps).toEqual([{ status: 'ok', detail: '2.0.2' }]);
    expect(t.logs).toEqual([]);
  });

  it('首次探测 stalled：失败步骤照写，最后报宿主失败', async () => {
    const t = trace();
    const result = await cliRepairOf({
      probe: async () => verdict({ ok: false, missing: true, stalled: true, detail: '卡住了' }),
      install: vi.fn(okInstall),
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toEqual({ error: '卡住了', failure: 'host', guidance: 'host' });
    expect(t.steps).toEqual([{ status: 'failed', detail: '卡住了' }]);
  });

  it('命令在但不是缺件也不是落后：归 shell，不安装', async () => {
    const install = vi.fn(okInstall);
    const t = trace();
    const result = await cliRepairOf({
      probe: async () => verdict({ ok: false, missing: false, behind: false, detail: 'permission denied' }),
      install,
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toEqual({ error: 'permission denied', failure: 'permission', guidance: 'shell' });
    expect(install).not.toHaveBeenCalled();
    expect(t.steps).toEqual([{ status: 'failed', detail: 'permission denied' }]);
  });

  it('没有 npm 且装不上：缺件失败，不调用 install', async () => {
    const install = vi.fn(okInstall);
    const t = trace();
    const result = await cliRepairOf({
      probe: async () => verdict({ ok: false, missing: true, detail: '没装' }),
      install,
      npmMissing: true,
      installCommand: 'npm i opencli',
      emit: t.emit,
    });
    const detail = '没有 npm：装不了 opencli（只影响 opencli 安装）';
    expect(result.failure).toEqual({ error: detail, failure: 'missing', guidance: 'install' });
    expect(install).not.toHaveBeenCalled();
    expect(t.logs).toEqual(['> 体检为何要装：没装']);
    expect(t.steps).toEqual([{ status: 'failed', detail }]);
  });

  it('没有 npm 但原来落后：保留旧版并告警', async () => {
    const install = vi.fn(okInstall);
    const t = trace();
    const result = await cliRepairOf({
      probe: async () =>
        verdict({ ok: false, missing: false, behind: true, installedVersion: '2.3.0', detail: '装的是 2.3.0' }),
      install,
      npmMissing: true,
      installCommand: 'npm i opencli',
      emit: t.emit,
    });
    const detail = '没有 npm：装不了 opencli（只影响 opencli 安装）';
    expect(result.failure).toBeUndefined();
    expect(result.keptOld).toBe(true);
    expect(install).not.toHaveBeenCalled();
    expect(t.phases).toEqual(['checking']);
    expect(t.steps).toEqual([{ status: 'warn', detail: `升级没成：${detail}` }]);
    expect(t.logs).toEqual(['> 体检为何要装：装的是 2.3.0', '> 先按现有的版本用：' + detail]);
  });

  it('npmMissing 只认 npm 开头的安装命令；pnpm 仍走安装', async () => {
    const probe = vi
      .fn<() => Promise<OpencliVersionVerdict>>()
      .mockResolvedValueOnce(verdict({ ok: false, missing: true, detail: '没装' }))
      .mockResolvedValueOnce(verdict());
    const install = vi.fn(okInstall);
    const t = trace();
    const result = await cliRepairOf({
      probe,
      install,
      npmMissing: true,
      installCommand: 'pnpm add opencli',
      emit: t.emit,
    });
    expect(result.failure).toBeUndefined();
    expect(install).toHaveBeenCalledTimes(1);
    expect(t.phases).toEqual(['installing', 'checking']);
    expect(t.steps).toEqual([
      { status: 'running', task: 'install', command: 'pnpm add opencli' },
      { status: 'running', task: 'check' },
      { status: 'ok', detail: '2.0.2' },
    ]);
  });

  it('落后时安装失败：保留旧版，不再复探', async () => {
    const probe = vi.fn(async () =>
      verdict({ ok: false, missing: false, behind: true, installedVersion: '2.3.0', detail: '装的是 2.3.0' }),
    );
    const install = vi.fn(async () => ({ ok: false, detail: '网络断了' }));
    const t = trace();
    const result = await cliRepairOf({ probe, install, npmMissing: false, installCommand: 'npm i', emit: t.emit });
    expect(result.failure).toBeUndefined();
    expect(result.keptOld).toBe(true);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
    expect(t.phases).toEqual(['installing', 'checking']);
    expect(t.steps).toEqual([
      { status: 'running', task: 'update', command: 'npm i' },
      { status: 'warn', detail: '升级没成：网络断了', command: 'npm i' },
    ]);
    expect(t.logs).toEqual(['> 体检为何要装：装的是 2.3.0', '> 先按现有的版本用：网络断了']);
  });

  it('区间外但已装旧版：安装失败按缺件硬失败，任务仍是 update', async () => {
    const t = trace();
    const result = await cliRepairOf({
      probe: async () =>
        verdict({ ok: false, missing: true, behind: false, installedVersion: '2.1.0', detail: '这段只认' }),
      install: async () => ({ ok: false, detail: '下载失败' }),
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toEqual({ error: '下载失败', failure: 'unknown', guidance: 'install' });
    expect(t.steps).toEqual([
      { status: 'running', task: 'update', command: 'npm i' },
      { status: 'failed', detail: '下载失败', command: 'npm i' },
    ]);
  });

  it('缺件安装成功并复探通过：最后报新版本', async () => {
    const probe = vi
      .fn<() => Promise<OpencliVersionVerdict>>()
      .mockResolvedValueOnce(verdict({ ok: false, missing: true, detail: '没装' }))
      .mockResolvedValueOnce(verdict({ detail: '2.0.2' }));
    const install = vi.fn(okInstall);
    const t = trace();
    const result = await cliRepairOf({ probe, install, npmMissing: false, installCommand: 'npm i', emit: t.emit });
    expect(result.failure).toBeUndefined();
    expect(probe).toHaveBeenCalledTimes(2);
    expect(t.phases).toEqual(['installing', 'checking']);
    expect(t.steps).toEqual([
      { status: 'running', task: 'install', command: 'npm i' },
      { status: 'running', task: 'check' },
      { status: 'ok', detail: '2.0.2' },
    ]);
  });

  it('落后时装上了但复探不通过：仍保留旧版', async () => {
    const probe = vi
      .fn<() => Promise<OpencliVersionVerdict>>()
      .mockResolvedValueOnce(
        verdict({ ok: false, missing: false, behind: true, installedVersion: '2.3.0', detail: '装的是 2.3.0' }),
      )
      .mockResolvedValueOnce(verdict({ ok: false, missing: false, behind: true, detail: '还是 2.3.0' }));
    const t = trace();
    const result = await cliRepairOf({
      probe,
      install: vi.fn(okInstall),
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toBeUndefined();
    expect(result.keptOld).toBe(true);
    expect(t.phases).toEqual(['installing', 'checking', 'checking']);
    expect(t.steps).toEqual([
      { status: 'running', task: 'update', command: 'npm i' },
      { status: 'running', task: 'check' },
      { status: 'warn', detail: '升级没成：还是 2.3.0', command: 'npm i' },
    ]);
  });

  it('缺件安装成功但复探不通过：报 path，不保留旧版', async () => {
    const probe = vi
      .fn<() => Promise<OpencliVersionVerdict>>()
      .mockResolvedValueOnce(verdict({ ok: false, missing: true, detail: '没装' }))
      .mockResolvedValueOnce(verdict({ ok: false, missing: false, behind: false, detail: '装完也调不动' }));
    const t = trace();
    const result = await cliRepairOf({
      probe,
      install: vi.fn(okInstall),
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toEqual({ error: '装完也调不动', failure: 'unknown', guidance: 'path' });
    expect(t.steps).toEqual([
      { status: 'running', task: 'install', command: 'npm i' },
      { status: 'running', task: 'check' },
      { status: 'failed', detail: '装完也调不动', command: 'npm i' },
    ]);
  });

  it('复探 stalled：归宿主失败', async () => {
    const probe = vi
      .fn<() => Promise<OpencliVersionVerdict>>()
      .mockResolvedValueOnce(verdict({ ok: false, missing: true, detail: '没装' }))
      .mockResolvedValueOnce(verdict({ ok: false, missing: false, stalled: true, detail: '卡住了' }));
    const t = trace();
    const result = await cliRepairOf({
      probe,
      install: vi.fn(okInstall),
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toEqual({ error: '卡住了', failure: 'host', guidance: 'host' });
    expect(t.steps).toEqual([
      { status: 'running', task: 'install', command: 'npm i' },
      { status: 'running', task: 'check' },
      { status: 'failed', detail: '卡住了' },
    ]);
  });

  it('首次 behind=false 带入后续：复探说落后也按 path 失败', async () => {
    const probe = vi
      .fn<() => Promise<OpencliVersionVerdict>>()
      .mockResolvedValueOnce(verdict({ ok: false, missing: true, detail: '没装' }))
      .mockResolvedValueOnce(
        verdict({ ok: false, missing: false, behind: true, installedVersion: '2.3.0', detail: '装的是 2.3.0' }),
      );
    const t = trace();
    const result = await cliRepairOf({
      probe,
      install: vi.fn(okInstall),
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toEqual({ error: '装的是 2.3.0', failure: 'unknown', guidance: 'path' });
    expect(t.steps).toEqual([
      { status: 'running', task: 'install', command: 'npm i' },
      { status: 'running', task: 'check' },
      { status: 'failed', detail: '装的是 2.3.0', command: 'npm i' },
    ]);
  });

  it('首次 behind=true 带入后续：复探说区间外也保留旧版', async () => {
    const probe = vi
      .fn<() => Promise<OpencliVersionVerdict>>()
      .mockResolvedValueOnce(
        verdict({ ok: false, missing: false, behind: true, installedVersion: '2.3.0', detail: '装的是 2.3.0' }),
      )
      .mockResolvedValueOnce(
        verdict({ ok: false, missing: true, installedVersion: '2.1.0', detail: '这段只认' }),
      );
    const t = trace();
    const result = await cliRepairOf({
      probe,
      install: vi.fn(okInstall),
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    expect(result.failure).toBeUndefined();
    expect(result.keptOld).toBe(true);
    expect(t.steps).toEqual([
      { status: 'running', task: 'update', command: 'npm i' },
      { status: 'running', task: 'check' },
      { status: 'warn', detail: '升级没成：这段只认', command: 'npm i' },
    ]);
  });

  it('安装回调抛异常：原样冒泡，不做额外收尾', async () => {
    const t = trace();
    const run = cliRepairOf({
      probe: async () => verdict({ ok: false, missing: true, detail: '没装' }),
      install: async () => {
        throw new Error('安装器坏了');
      },
      npmMissing: false,
      installCommand: 'npm i',
      emit: t.emit,
    });
    await expect(run).rejects.toThrow('安装器坏了');
    expect(t.phases).toEqual(['installing']);
    expect(t.steps).toEqual([{ status: 'running', task: 'install', command: 'npm i' }]);
  });

  it('安装命令前面的空白不影响 npm 判断', async () => {
    const install = vi.fn(okInstall);
    const t = trace();
    const result = await cliRepairOf({
      probe: async () => verdict({ ok: false, missing: true, detail: '没装' }),
      install,
      npmMissing: true,
      installCommand: '  npm i opencli',
      emit: t.emit,
    });
    expect(result.failure?.guidance).toBe('install');
    expect(install).not.toHaveBeenCalled();
  });
});
