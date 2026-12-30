import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { toolchainIn } from '@/shared/api/host/diy/diy-toolchain';
import { toolchainRun, unitToolchainOf } from '../model/diy/diy-toolchain';
import { createDiyRig } from './diy-harness';

const rig = createDiyRig();

function withBin(): void {
  const bin = path.join(rig.WORKSHOP(), 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'dsh-wb-module'), '');
}

function seamRecord(): { seam: Seam; requests: Array<Record<string, unknown>> } {
  const requests: Array<Record<string, unknown>> = [];
  const seam = {
    run: async (request: Record<string, unknown>) => {
      requests.push(request);
      return { exitCode: 0, timedOut: false, aborted: false, stdout: '', stderr: '', truncated: false, stalled: false };
    },
  } as unknown as Seam;
  return { seam, requests };
}

describe('unitToolchainOf', () => {
  it('工作区里有 dsh-wb-module 就给缝与二进制，并把模块解出来', async () => {
    const dir = rig.scaffold('demo');
    withBin();
    const { ctx } = rig.harness({ probe: [{}] });

    const found = await unitToolchainOf(
      ctx as never,
      rig.diyExec() as never,
      () => ({ unit: 'demo', name: 'demo', description: '', dir, installed: false }),
      { unit: 'demo' },
      '构建',
    );

    expect(found.root).toBe(rig.WORKSHOP());
    expect(found.found.dir).toBe(dir);
    expect(found.bin.endsWith('dsh-wb-module')).toBe(true);
    expect(typeof found.seam.run).toBe('function');
  });

  it('没有 shell 服务就回话：说清是这件事做不了，不是模块的问题', async () => {
    const dir = rig.scaffold('demo');
    withBin();
    const { ctx } = rig.harness();

    await expect(
      unitToolchainOf(
        ctx as never,
        rig.diyExec() as never,
        () => ({ unit: 'demo', name: 'demo', description: '', dir, installed: false }),
        { unit: 'demo' },
        '构建',
      ),
    ).rejects.toThrow(/没有 shell 服务/);
  });

  it('工作区里没有 dsh-wb-module 就点名先装依赖', async () => {
    const dir = rig.scaffold('demo');
    const { ctx } = rig.harness({ probe: [{}] });

    await expect(
      unitToolchainOf(
        ctx as never,
        rig.diyExec() as never,
        () => ({ unit: 'demo', name: 'demo', description: '', dir, installed: false }),
        { unit: 'demo' },
        '构建',
      ),
    ).rejects.toThrow(/先执行 pnpm install/);
  });
});

describe('toolchainRun', () => {
  it('把 cwd 翻成 workdir；没给的会话与环境不塞空值', async () => {
    const { seam, requests } = seamRecord();

    await toolchainRun(seam, { argv: ['bin', 'build'], intent: { kind: 'workspace' }, cwd: '/w/module', timeoutMs: 1000 });

    expect(requests).toEqual([
      { argv: ['bin', 'build'], intent: { kind: 'workspace' }, workdir: '/w/module', timeoutMs: 1000 },
    ]);
  });

  it('会话与环境给了就原样带上', async () => {
    const { seam, requests } = seamRecord();
    const session = { id: 's1' };

    await toolchainRun(seam, {
      command: 'bin build',
      intent: { kind: 'workspace' },
      session,
      env: { A: '1' },
      cwd: '/w/module',
      timeoutMs: 1000,
    });

    expect(requests[0]?.['session']).toBe(session);
    expect(requests[0]?.['env']).toEqual({ A: '1' });
  });
});

describe('toolchainIn：根与候选模块目录里找 dsh-wb-module', () => {
  const roots: string[] = [];

  function tempRoot(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-toolchain-'));
    roots.push(root);
    return root;
  }

  function withBin(dir: string): string {
    const file = path.join(dir, 'node_modules', '.bin', 'dsh-wb-module');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    return file;
  }

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('根有就用根', () => {
    const root = tempRoot();
    const mod = path.join(root, 'packages', 'module-a');
    fs.mkdirSync(mod, { recursive: true });
    const bin = withBin(root);
    withBin(mod);

    expect(toolchainIn(root, [mod])).toEqual({ bin, dir: root });
  });

  it('根没有就按候选顺序找第一个有工具的模块目录', () => {
    const root = tempRoot();
    const first = path.join(root, 'packages', 'module-a');
    const second = path.join(root, 'packages', 'module-b');
    fs.mkdirSync(first, { recursive: true });
    fs.mkdirSync(second, { recursive: true });
    const bin = withBin(second);

    expect(toolchainIn(root, [first, second])).toEqual({ bin, dir: second });
  });

  it('兜底脚本路径也认', () => {
    const root = tempRoot();
    const mod = path.join(root, 'packages', 'module-a');
    fs.mkdirSync(mod, { recursive: true });
    const file = path.join(mod, 'node_modules', '@dsh-workbench', 'module-tools', 'bin', 'dsh-wb-module.mjs');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');

    expect(toolchainIn(root, [mod])).toEqual({ bin: file, dir: mod });
  });

  it('都没有给 null', () => {
    const root = tempRoot();
    const mod = path.join(root, 'packages', 'module-a');
    fs.mkdirSync(mod, { recursive: true });

    expect(toolchainIn(root, [mod])).toBeNull();
    expect(toolchainIn(root, [])).toBeNull();
  });
});
