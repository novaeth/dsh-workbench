import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LibNeed } from '@dsh-workbench/shared/host';
import { createLibReader } from '../index.js';

const NEED: LibNeed = {
  kind: 'lib',
  name: 'demo-lib',
  purpose: '测试',
  sources: [{ kind: 'npm', package: 'demo-lib' }],
};

const dirs: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-lib-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('createLibReader', () => {
  it('从 root/<name>/<entry> 加载 ESM', async () => {
    const root = tempRoot();
    mkdirSync(join(root, 'demo-lib', 'src'), { recursive: true });
    writeFileSync(join(root, 'demo-lib', 'src', 'hello.js'), 'export const hello = 42;\n');
    const reader = createLibReader({ roots: [root], env: {} });
    const loaded = await reader.load<{ hello: number }>(NEED, 'src/hello.js');
    expect(loaded.hello).toBe(42);
  });

  it('找不到时回 lib-missing，并带 npm 安装提示', async () => {
    const reader = createLibReader({ roots: [tempRoot()], env: {} });
    await expect(reader.load(NEED, 'src/hello.js')).rejects.toMatchObject({
      code: 'lib-missing',
      hint: expect.stringContaining('pnpm add'),
    });
  });

  it('★ 库是 pnpm 的链接（junction / 软链）→ 按真实目录加载，依赖从真实目录那一层找', async () => {
    const base = tempRoot();
    const variant = join(base, 'libs', 'node_modules', '.pnpm', 'opencli-workflow@1.1.31', 'node_modules');
    mkdirSync(join(variant, 'opencli-workflow', 'src'), { recursive: true });
    mkdirSync(join(variant, 'ora'), { recursive: true });
    writeFileSync(join(variant, 'ora', 'package.json'), JSON.stringify({ name: 'ora', version: '5.4.1', main: 'index.js' }));
    writeFileSync(join(variant, 'ora', 'index.js'), 'export default function ora() { return "real"; }\n');
    writeFileSync(
      join(variant, 'opencli-workflow', 'package.json'),
      JSON.stringify({ name: 'opencli-workflow', version: '1.1.31', type: 'module', dependencies: { ora: '^5.4.0' } }),
    );
    writeFileSync(
      join(variant, 'opencli-workflow', 'src', 'hello.js'),
      "import ora from 'ora';\nexport const hello = ora();\n",
    );
    const root = join(base, 'libs', 'node_modules');
    symlinkSync(join(variant, 'opencli-workflow'), join(root, 'opencli-workflow'), 'junction');
    const reader = createLibReader({ roots: [root], env: {} });
    const need: LibNeed = { ...NEED, name: 'opencli-workflow', sources: [{ kind: 'npm', package: 'opencli-workflow' }] };
    const loaded = await reader.load<{ hello: string }>(need, 'src/hello.js');
    expect(loaded.hello).toBe('real');
  });

  it('拒绝绝对路径与跳出 lib 目录', async () => {
    const reader = createLibReader({ roots: [tempRoot()], env: {} });
    await expect(reader.load(NEED, '/etc/passwd')).rejects.toMatchObject({
      code: 'lib-path-invalid',
    });
    await expect(reader.load(NEED, '../x.js')).rejects.toMatchObject({
      code: 'lib-path-invalid',
    });
  });
});
