import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as arch from '../arch.mjs';
import * as kit from '../kit.mjs';
import * as lint from '../lint.mjs';
import * as primitives from '../primitives.mjs';
import { createCheckContext } from '../../support/check-context.mjs';
import { BIN, findToolchain, linkToolchain, writeCoverageReport } from '../../../scripts/selfcheck/lib.mjs';

const CORE = fileURLToPath(new URL('../../../../core/', import.meta.url));
const ENV_KEYS = ['DSH_WB_ONLY', 'DSH_WB_ONLY_ARGS', 'DSH_WB_ROOT', 'DSH_WB_CORE_CLIENT'];
const ORIGINAL_ENV = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const ROOTS = [];

function clearInvocationEnv() {
  delete process.env.DSH_WB_ONLY;
  delete process.env.DSH_WB_ONLY_ARGS;
  delete process.env.DSH_WB_CORE_CLIENT;
}

async function inCwd(dir, body) {
  const previous = process.cwd();
  process.chdir(dir);
  try {
    return await body();
  } finally {
    process.chdir(previous);
  }
}

function demoWorkspace() {
  const workspace = mkdtempSync(join(tmpdir(), 'wb-check-context-'));
  ROOTS.push(workspace);
  const probe = join(workspace, 'packages', 'module-demo');
  execFileSync(process.execPath, [BIN, 'init', 'demo', '--dir', probe, '--template', 'diy'], { stdio: 'pipe' });
  linkToolchain(findToolchain(), join(probe, 'node_modules'));
  const name = JSON.parse(readFileSync(join(probe, 'package.json'), 'utf8')).name;
  return { workspace, probe, name };
}

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
  for (const key of ENV_KEYS) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
});

describe('判据从 context 取 only 与 flags', () => {
  it('kit：单独跑 kit 且 --file 指定成员时列出类型文件路径，不读环境变量', async () => {
    clearInvocationEnv();
    const scoped = await inCwd(CORE, () =>
      kit.run({
        scope: new Set(),
        context: createCheckContext({ only: 'kit', args: ['--file', 'Card'] }),
      }),
    );
    expect(scoped.notes.join('\n')).toMatch(/--file Card：\S+\.d\.ts/);

    const bare = await inCwd(CORE, () =>
      kit.run({ scope: new Set(), context: createCheckContext({ args: [] }) }),
    );
    expect(bare.notes.join('\n')).toContain('查看这份工作台的 kit 内容');
  });

  it('primitives：单独跑 primitives 且 --file 指定成员时列出类型文件路径与清单', async () => {
    clearInvocationEnv();
    const scoped = await inCwd(CORE, () =>
      primitives.run({
        scope: new Set(),
        context: createCheckContext({ only: 'primitives', args: ['--file', 'Button'] }),
      }),
    );
    expect(scoped.notes.join('\n')).toContain('已安装：');
    expect(scoped.notes.join('\n')).toMatch(/--file Button：\S+\.d\.ts/);
    expect(scoped.payload?.onlyPrimitives?.components).toContain('Button');

    const bare = await inCwd(CORE, () =>
      primitives.run({ scope: new Set(), context: createCheckContext({ args: [] }) }),
    );
    expect(bare.notes.join('\n')).toContain('查看 dsh 原语内容');
  });

  it('arch：--update-coverage 让缺覆盖率的探针通过并写回基线', async () => {
    clearInvocationEnv();
    const { workspace, probe, name } = demoWorkspace();
    writeCoverageReport(probe);
    rmSync(join(probe, 'arch.coverage.json'), { force: true });
    process.env.DSH_WB_ROOT = workspace;
    const scope = new Set([name]);
    const result = await inCwd(probe, () =>
      arch.run({
        scope,
        context: createCheckContext({ only: 'arch', args: ['--update-coverage'], scope }),
      }),
    );
    expect(result.status).toBe('pass');
    expect(existsSync(join(probe, 'arch.coverage.json'))).toBe(true);
  });

  it('lint：单独跑 lint 时展开 warn 行与全部 problems，不设环境变量也成立', async () => {
    clearInvocationEnv();
    const { workspace, probe, name } = demoWorkspace();
    process.env.DSH_WB_ROOT = workspace;
    writeFileSync(
      join(probe, 'src', 'components', 'Impure.tsx'),
      'export function Random() {\n  return <div>{Math.random()}</div>;\n}\n',
    );
    const warned = await inCwd(probe, () =>
      lint.run({ context: createCheckContext({ only: 'lint', args: [] }) }),
    );
    expect(warned.status).toBe('pass');
    expect(warned.notes.join('\n')).toContain('warn（不挡门禁）');

    const lines = Array.from({ length: 45 }, (_unused, index) => `  console.log('x${String(index)}');`);
    writeFileSync(
      join(probe, 'src', 'model', 'many.ts'),
      `export function noisy(): void {\n${lines.join('\n')}\n}\n`,
    );
    const full = await inCwd(probe, () =>
      lint.run({ context: createCheckContext({ args: [] }) }),
    );
    expect(full.status).toBe('fail');
    expect(full.problems).toHaveLength(40);

    const single = await inCwd(probe, () =>
      lint.run({ context: createCheckContext({ only: 'lint', args: [] }) }),
    );
    expect(single.status).toBe('fail');
    expect(single.problems).toHaveLength(45);
  });
});
