import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ShellCall, ShellReply } from '@dsh-workbench/shared/testing';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { RELEASE_CONTRACT } from '@dsh-workbench/shared/host-internal/unit';
import { afterEach, describe, expect, it } from 'vitest';
import { toolchainArgvOf, toolchainBinAmong, toolchainBinOf } from '../diy/diy-toolchain';
import { createPublicTypeMemo } from '../diy-recon/diy-types';
import { surfaceAnswerOf } from '../diy-recon/diy-surface';
import { surfaceRigOf, type SurfaceRig } from './diy-surface-rig';
import { fakeSeamOf } from '@dsh-workbench/shared/testing';

const PACKAGES_DIR = join(import.meta.dirname, '..', '..', '..', '..', '..', '..');
const MODULE_TOOL_BIN = join(PACKAGES_DIR, 'module-tools', 'bin', 'dsh-wb-module.mjs');
const PRIMITIVES_DIR = join(PACKAGES_DIR, 'workbench', 'node_modules', '@deepseek-ai', 'dsh-client-ui-primitives');

const rigs: SurfaceRig[] = [];

function rejectingRig(reply: (call: ShellCall, index: number) => ShellReply): SurfaceRig {
  const made = surfaceRigOf(reply);
  rigs.push(made);
  return made;
}

afterEach(() => {
  for (const made of rigs.splice(0)) made.dispose();
});

describe('workbench_diy_surface · 工具链回话不对的时候', () => {
  it('★ 非零退出码：报错带上退出码与末尾三行（不假装拿到了清单）', async () => {
    const reply = () => ({ exitCode: 2, stdout: 'line-a\nline-b\nline-c\nline-d\n', stderr: 'boom\n' });
    const query = rejectingRig(reply);

    await expect(query.answer({ scope: 'primitives' })).rejects.toThrow(/未成功（exit 2）/);
    await expect(query.answer({ scope: 'kit' })).rejects.toThrow(/c \| line-d/);
  });

  it('★ 退出码 0 但 stdout 不是 JSON：报错带上最后两行，别把裸文本当清单', async () => {
    const reply = () => ({ stdout: 'Command failed\nplain text\n' });
    const query = rejectingRig(reply);

    await expect(query.answer({ scope: 'primitives' })).rejects.toThrow(/没回 JSON/);
    await expect(query.answer({ scope: 'kit' })).rejects.toThrow(/plain text/);
  });

  it('★ 判据红（exit 1）但机器档还在：照常返回清单，且**诊断被丢掉**（这是清单工具）', async () => {
    const payload = { buckets: { components: ['Card'] }, problems: ['@neg/module-kit: 产物用了这份外壳里没有的 kit.components.StateBlock'] };
    const query = rejectingRig(() => ({ exitCode: 1, stdout: `${JSON.stringify(payload)}\n`, stderr: '' }));

    const answer = await query.answer({ scope: 'kit' });
    expect(answer.kit).toEqual({ buckets: { components: ['Card'] } });
    expect(Object.keys(answer.kit ?? {})).toEqual(['buckets']);
  });

  it('★ 判据红且没有机器档：报错要说清是"判据红"而不是工具链坏了，并把 findings 带上', async () => {
    const findings = '@neg/module-kit: 产物用了这份外壳里没有的 kit.components.StateBlock —— 卡片首帧会炸';
    const query = rejectingRig(() => ({ exitCode: 1, stdout: `${findings}\n`, stderr: '' }));

    await expect(query.answer({ scope: 'kit' })).rejects.toThrow(/不是工具链坏了，是工作区里有模块过不了判据/);
    await expect(query.answer({ scope: 'kit' })).rejects.toThrow(/kit.components.StateBlock/);
  });

  it('合法 JSON 但不是对象（比如就一个 null）：当"没回 JSON"处理 —— 不假装是空表', async () => {
    const query = rejectingRig(() => ({ stdout: 'null' }));

    await expect(query.answer({ scope: 'kit' })).rejects.toThrow(/没回 JSON/);
  });

  it('★ 没回 JSON 又没给后备：报错点明按 RELEASE_CONTRACT 把 module-tools 升到下限', async () => {
    const query = rejectingRig(() => ({ stdout: '✔ 人话一行\n' }));
    const minimum = RELEASE_CONTRACT.minimumToolchain.replaceAll('.', '\\.');

    await expect(query.answer({ scope: 'kit' })).rejects.toThrow(
      new RegExp(`把 @dsh-workbench/module-tools 升到 >=${minimum}`),
    );
    expect(query.commands).toHaveLength(1);
  });
});

describe('workbench_diy_surface · 真跑一遍工具链', () => {
  it.skipIf(!existsSync(MODULE_TOOL_BIN) || !existsSync(PRIMITIVES_DIR))(
    '★ 一条龙：runShell（resolve → execute → result）跑真 CLI、解析 JSON、落到 Button 的声明',
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'dsh-wb-run-'));
      try {
        mkdirSync(join(root, 'packages'), { recursive: true });
        const binDir = join(root, 'node_modules', '.bin');
        mkdirSync(binDir, { recursive: true });
        const wrapper = join(binDir, 'dsh-wb-module');
        writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${MODULE_TOOL_BIN}" "$@"\n`, { mode: 0o755 });
        const scope = join(root, 'node_modules', '@deepseek-ai');
        mkdirSync(scope, { recursive: true });
        symlinkSync(PRIMITIVES_DIR, join(scope, 'dsh-client-ui-primitives'));

        const bin = toolchainBinOf(root);
        expect(bin).toBe(wrapper);
        const fake = createFakeShell((call) => ({
          stdout: execFileSync('/bin/sh', ['-c', call.command], { cwd: call.workdir, encoding: 'utf8' }),
        }));
        const runtime = { root, seam: fakeSeamOf(fake.shell), profileDirOf: () => null, typeMemo: createPublicTypeMemo() };

        const payload = await surfaceAnswerOf({ scope: 'primitives' }, runtime);

        expect(fake.calls[0]?.workdir).toBe(root);
        expect(payload.text).toMatch(/原语 \d+\.\d+\.\d+/);
        expect(Object.keys((payload.primitives ?? {})['files'] as Record<string, unknown>).length).toBeGreaterThan(90);
        const button = await surfaceAnswerOf({ scope: 'primitives', name: 'Button' }, runtime);
        expect(button.text).toContain('Render a button.');
        expect(button.text).toContain("@param props.variant - visual family (default 'ghost')");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});

describe('workbench_diy_surface · 工具链定位与起命令', () => {
  it('★ 先认工坊根 node_modules/.bin 里的那个，其次认包里的 bin 脚本', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-wb-bin-'));
    try {
      expect(toolchainBinOf(dir)).toBeNull();
      const script = join(dir, 'node_modules', '@dsh-workbench', 'module-tools', 'bin');
      mkdirSync(script, { recursive: true });
      const file = join(script, 'dsh-wb-module.mjs');
      writeFileSync(file, '');
      expect(toolchainBinOf(dir)).toBe(file);
      const binDir = join(dir, 'node_modules', '.bin');
      mkdirSync(binDir, { recursive: true });
      const bin = join(binDir, 'dsh-wb-module');
      writeFileSync(bin, '');
      expect(toolchainBinOf(dir)).toBe(bin);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('路径里有空格也要引起来（工坊可能住在「我的 文档」这种地方）', async () => {
    const base = mkdtempSync(join(tmpdir(), 'dsh-wb-space-'));
    try {
      const root = join(base, 'my work');
      mkdirSync(join(root, 'node_modules', '.bin'), { recursive: true });
      const bin = join(root, 'node_modules', '.bin', 'dsh-wb-module');
      writeFileSync(bin, '');
      const fake = createFakeShell(() => ({ stdout: '{}' }));

      await surfaceAnswerOf({ scope: 'kit' }, { root, seam: fakeSeamOf(fake.shell), profileDirOf: () => null, typeMemo: createPublicTypeMemo() });

      expect(fake.calls[0]?.command).toBe(`'${bin}' check --only kit --json`);
      expect(fake.calls[0]?.workdir).toBe(root);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('★ 回退到包里的 .mjs 时用 node 起（win32 上 .mjs 不是可执行扩展名）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-wb-mjs-'));
    try {
      const script = join(dir, 'node_modules', '@dsh-workbench', 'module-tools', 'bin');
      mkdirSync(script, { recursive: true });
      const file = join(script, 'dsh-wb-module.mjs');
      writeFileSync(file, '');
      expect(toolchainBinOf(dir)).toBe(file);
      const fake = createFakeShell(() => ({ stdout: '{}' }));

      await surfaceAnswerOf({ scope: 'kit' }, { root: dir, seam: fakeSeamOf(fake.shell), profileDirOf: () => null, typeMemo: createPublicTypeMemo() });

      expect(fake.calls[0]?.command).toBe(`${quoteShellArg(process.execPath)} '${file}' check --only kit --json`);
      expect(toolchainArgvOf(file)).toEqual([process.execPath, file]);
      expect(toolchainArgvOf(join(dir, 'node_modules', '.bin', 'dsh-wb-module'))).toEqual([
        join(dir, 'node_modules', '.bin', 'dsh-wb-module'),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('★★ 根上没有工具链就往模块包里找（modules-repo 那种「工具链只在各模块包 node_modules」的布局）', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-wb-among-'));
    try {
      const moduleDir = join(root, 'packages', 'module-demo');
      mkdirSync(moduleDir, { recursive: true });

      expect(toolchainBinAmong(root, [moduleDir])).toBeNull();
      expect(toolchainBinAmong(root, [])).toBeNull();

      const inModule = join(moduleDir, 'node_modules', '.bin');
      mkdirSync(inModule, { recursive: true });
      const bin = join(inModule, 'dsh-wb-module');
      writeFileSync(bin, '');

      expect(toolchainBinAmong(root, [moduleDir])).toBe(bin);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('根上有就用根上的（模块包那份只是后备）', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-wb-among-root-'));
    try {
      const moduleDir = join(root, 'packages', 'module-demo');
      const ownBin = join(root, 'node_modules', '.bin');
      mkdirSync(ownBin, { recursive: true });
      mkdirSync(join(moduleDir, 'node_modules', '.bin'), { recursive: true });
      writeFileSync(join(ownBin, 'dsh-wb-module'), '');
      writeFileSync(join(moduleDir, 'node_modules', '.bin', 'dsh-wb-module'), '');

      expect(toolchainBinAmong(root, [moduleDir])).toBe(join(ownBin, 'dsh-wb-module'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});