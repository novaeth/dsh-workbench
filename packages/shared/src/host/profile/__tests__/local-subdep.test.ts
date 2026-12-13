import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { allowLocalSubdep, localSubdepIn } from '../local-subdep.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('pnpm 本地子依赖授权', () => {
  it('★ 从 pnpm 错误里认出父包、子包和本地路径', () => {
    const output = [
      'Error: ERR_PNPM_LOCAL_SUBDEP_NOT_ALLOWED',
      '  × adding a new package',
      '  ╰─▶ Failed to resolve dependency tree: Local dependency "@dsh-workbench/core" (link:../../../项目/packages/core) is not allowed in non-local package "@dsh-workbench/module-coding-missions@0.3.2"',
    ].join('\n');
    expect(localSubdepIn(output)).toEqual({
      child: '@dsh-workbench/core',
      target: '../../../项目/packages/core',
      parent: '@dsh-workbench/module-coding-missions@0.3.2',
    });
    expect(localSubdepIn('other error')).toBeUndefined();
  });

  it('★ 授权写进 profile 的 pnpm-workspace.yaml，路径按 profile 解析', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wb-local-subdep-'));
    roots.push(root);
    await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - .\n', 'utf8');
    await allowLocalSubdep(root, {
      child: '@dsh-workbench/core',
      target: '../packages/core',
      parent: '@dsh-workbench/module-coding-missions@0.3.2',
    });
    const workspace = parse(await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8')) as {
      overrides?: Record<string, string>;
    };
    expect(workspace.overrides).toEqual({
      '@dsh-workbench/module-coding-missions@0.3.2>@dsh-workbench/core': `link:${join(root, '..', 'packages', 'core')}`,
    });
  });
});
