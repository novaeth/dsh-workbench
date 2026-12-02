import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createFakeShell } from '../../../testing/host-fakes.js';
import { moduleCommandModeOf, WINDOWS_MODULE_SANDBOX_ENV, windowsModuleSandboxEnabled } from '../policy.js';
import { createSeam } from '../run.js';
import { createUnitSeam } from '../unit-seam.js';

const ROOT = mkdtempSync(join(tmpdir(), 'dsh-wb-module-exception-'));
const PROJECT = join(ROOT, 'project');

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

function policyAt(fake: ReturnType<typeof createFakeShell>, index: number): unknown {
  return fake.calls[index]?.sandboxPolicy;
}

describe('模块命令的平台例外（纯函数）', () => {
  it('★ win32 × 模块 × 可写 → danger-full-access，并记下原因', () => {
    expect(
      moduleCommandModeOf({ platform: 'win32', source: 'unit', mode: 'workspace-write', enabled: true }),
    ).toEqual({ mode: 'danger-full-access', reason: 'win32-unit-command' });
  });

  it('win32 × 模块 × 只读 → 原样（只读不被平台例外穿过）', () => {
    expect(moduleCommandModeOf({ platform: 'win32', source: 'unit', mode: 'read-only', enabled: true })).toEqual({
      mode: 'read-only',
    });
  });

  it('win32 × 宿主自己的命令 → 原样', () => {
    expect(
      moduleCommandModeOf({ platform: 'win32', source: 'workbench', mode: 'workspace-write', enabled: true }),
    ).toEqual({ mode: 'workspace-write' });
    expect(moduleCommandModeOf({ platform: 'win32', source: undefined, mode: 'workspace-write', enabled: true })).toEqual({
      mode: 'workspace-write',
    });
  });

  it('darwin / linux × 模块 → 原样', () => {
    for (const platform of ['darwin', 'linux']) {
      expect(moduleCommandModeOf({ platform, source: 'unit', mode: 'workspace-write', enabled: true })).toEqual({
        mode: 'workspace-write',
      });
    }
  });

  it('开关关掉 → 原样', () => {
    expect(
      moduleCommandModeOf({ platform: 'win32', source: 'unit', mode: 'workspace-write', enabled: false }),
    ).toEqual({ mode: 'workspace-write' });
  });
});

describe('机器级开关', () => {
  it('缺省开；off / false / 0 关；大小写与空白不敏感', () => {
    expect(windowsModuleSandboxEnabled({})).toBe(true);
    expect(windowsModuleSandboxEnabled({ [WINDOWS_MODULE_SANDBOX_ENV]: 'on' })).toBe(true);
    expect(windowsModuleSandboxEnabled({ [WINDOWS_MODULE_SANDBOX_ENV]: ' off ' })).toBe(false);
    expect(windowsModuleSandboxEnabled({ [WINDOWS_MODULE_SANDBOX_ENV]: 'FALSE' })).toBe(false);
    expect(windowsModuleSandboxEnabled({ [WINDOWS_MODULE_SANDBOX_ENV]: '0' })).toBe(false);
  });
});

describe('模块门面的平台例外（执行缝）', () => {
  it('★ win32：模块命令交给 shell 的是 danger-full-access，事实写明原因与模块名', async () => {
    const fake = createFakeShell([{}]);
    const seam = createSeam({ shell: fake.shell, runtimeRoot: ROOT, platform: 'win32' });
    const unit = createUnitSeam({ seam, unit: 'gitops', runtimeRoot: ROOT });

    await unit.run({ command: 'gitops ls', scope: 'unit' });

    expect(policyAt(fake, 0)).toEqual({ mode: 'danger-full-access', workspaceRoot: ROOT });
    expect(seam.facts().at(-1)).toMatchObject({
      command: 'gitops ls',
      source: 'unit',
      unit: 'gitops',
      mode: 'danger-full-access',
      reason: 'win32-unit-command',
    });
  });

  it('★ win32：模块写工作区也按完全权限，写根仍是会话工作区', async () => {
    const fake = createFakeShell([{}]);
    const seam = createSeam({
      shell: fake.shell,
      runtimeRoot: ROOT,
      platform: 'win32',
      grantOf: () => ({ mode: 'workspace-write', workspaceRoot: PROJECT }),
    });
    const unit = createUnitSeam({ seam, unit: 'gitops', runtimeRoot: ROOT, declared: ['workspace'] });

    await unit.run({ command: 'gitops apply', scope: 'workspace', session: {} });

    expect(policyAt(fake, 0)).toEqual({ mode: 'danger-full-access', workspaceRoot: PROJECT });
  });

  it('★ win32：宿主自己的产品域命令照旧 workspace-write，不记原因', async () => {
    const fake = createFakeShell([{}]);
    const seam = createSeam({ shell: fake.shell, runtimeRoot: ROOT, platform: 'win32' });

    await seam.run({ command: 'npm view x version', intent: { kind: 'product' } });

    expect(policyAt(fake, 0)).toEqual({ mode: 'workspace-write', workspaceRoot: ROOT });
    expect(seam.facts().at(-1)?.reason).toBeUndefined();
  });

  it('★ win32：只读部署下模块命令保持只读', async () => {
    const fake = createFakeShell([{}]);
    const seam = createSeam({ shell: fake.shell, runtimeRoot: ROOT, platform: 'win32', ceiling: 'read-only' });
    const unit = createUnitSeam({ seam, unit: 'gitops', runtimeRoot: ROOT });

    await unit.run({ command: 'gitops ls', scope: 'unit' });

    expect(policyAt(fake, 0)).toEqual({ mode: 'read-only', workspaceRoot: ROOT });
  });

  it('★ 开关关掉：模块命令回到 workspace-write', async () => {
    const fake = createFakeShell([{}]);
    const seam = createSeam({ shell: fake.shell, runtimeRoot: ROOT, platform: 'win32', windowsModuleSandbox: false });
    const unit = createUnitSeam({ seam, unit: 'gitops', runtimeRoot: ROOT });

    await unit.run({ command: 'gitops ls', scope: 'unit' });

    expect(policyAt(fake, 0)).toEqual({ mode: 'workspace-write', workspaceRoot: ROOT });
    expect(seam.facts().at(-1)?.reason).toBeUndefined();
  });

  it('★ darwin / linux：模块命令一点不变', async () => {
    for (const platform of ['darwin', 'linux'] as const) {
      const fake = createFakeShell([{}]);
      const seam = createSeam({ shell: fake.shell, runtimeRoot: ROOT, platform });
      const unit = createUnitSeam({ seam, unit: 'gitops', runtimeRoot: ROOT });

      await unit.run({ command: 'gitops ls', scope: 'unit' });

      expect(policyAt(fake, 0)).toEqual({ mode: 'workspace-write', workspaceRoot: ROOT });
      expect(seam.facts().at(-1)?.reason).toBeUndefined();
    }
  });
});
