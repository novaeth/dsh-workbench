import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BinNeed, LibNeed } from '@dsh-workbench/shared/host-internal/unit';
import { binInstallCommand, libInstallCommand, libUninstallCommand } from '../../foundation/install.js';

const NEED: LibNeed = {
  kind: 'lib',
  name: 'demo-lib',
  purpose: '测试',
  sources: [{ kind: 'npm', package: 'demo-lib' }],
};

const BIN: BinNeed = {
  kind: 'bin',
  name: 'demo-bin',
  purpose: '测试',
  install: { kind: 'npm', package: 'demo-bin' },
};

const roots: string[] = [];

function withHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-libs-'));
  roots.push(dir);
  vi.stubEnv('DSH_HOME', dir);
  return join(dir, 'workbench', 'opencli', 'libs');
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('共用依赖的安装命令（libs 前缀；store 归执行缝注入的环境）', () => {
  it('★ 装到 libs，命令里不再手写 --store-dir', () => {
    const libs = withHome();
    const command = libInstallCommand({ need: NEED, source: { kind: 'npm', package: 'demo-lib' } });

    expect(command).toContain(`add --dir '${libs}'`);
    expect(command).toContain("'demo-lib@latest'");
    expect(command).not.toContain('--store-dir');
    expect(command).toContain("--allow-build='demo-lib'");
  });

  it('卸共用依赖也从 libs 前缀里删，命令带上包名', () => {
    const libs = withHome();
    const command = libUninstallCommand({ need: NEED });

    expect(command).toContain(`remove --dir '${libs}'`);
    expect(command).toContain("'demo-lib'");
  });

  it('★ 卸共用依赖也认 DSH_WB_PNPM 覆盖值', () => {
    withHome();
    vi.stubEnv('DSH_WB_PNPM', '/host/pnpm');
    expect(libUninstallCommand({ need: NEED })).toMatch(/^\/host\/pnpm remove --dir /);
  });

  it('bin 那条同样不写 store（与 lib 同一个来源：执行缝 env）', () => {
    withHome();
    const command = binInstallCommand(BIN, 'darwin', {});

    expect(command).not.toContain('--store-dir');
    expect(command).toContain("'demo-bin@latest'");
  });
});
