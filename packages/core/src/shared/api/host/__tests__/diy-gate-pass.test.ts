import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  GATE_PASS_TTL_MS,
  artifactDigestOf,
  commandsDigestOf,
  gatePassProblemOf,
  issueGatePass,
  sourceDigestOf,
} from '../diy/diy-gate-pass';

const roots: string[] = [];

function moduleDir(manifest: { version: string; author: string } = { version: '1.0.0', author: 'ada' }): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-pass-'));
  roots.push(root);
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'src', 'host.ts'), 'export const a = 1;\n');
  writeFileSync(join(root, 'dist', 'host.js'), 'built\n');
  writeFileSync(join(root, 'client.js'), 'built\n');
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: '@t/demo', ...manifest, dsh: { workbench: { unit: 'demo' } } }),
  );
  return root;
}

const scopeOf = (root: string) => ({ root, workspace: '/w/repo', unit: 'demo', name: '@t/demo', toolchain: 'module-tools@1.7.0', commands: commandsDigestOf(['build', 'typecheck', 'test', 'selfcheck', 'check', 'design']) });

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('门禁凭据：摘要与失效', () => {
  it('源码摘要在改源码后变、在只改 version / author 后不变', () => {
    const root = moduleDir();
    const before = sourceDigestOf(root);
    writeFileSync(join(root, 'src', 'host.ts'), 'export const a = 2;\n');
    expect(sourceDigestOf(root)).not.toBe(before);

    const bumped = moduleDir({ version: '2.0.0', author: 'bob' });
    const base = moduleDir();
    expect(sourceDigestOf(bumped)).toBe(sourceDigestOf(base));
  });

  it('产物摘要只看 dist 与 client.js', () => {
    const root = moduleDir();
    const before = artifactDigestOf(root);
    writeFileSync(join(root, 'src', 'host.ts'), 'export const a = 3;\n');
    expect(artifactDigestOf(root)).toBe(before);
    writeFileSync(join(root, 'dist', 'host.js'), 'rebuilt\n');
    expect(artifactDigestOf(root)).not.toBe(before);
  });

  it('刚签发的凭据没有意见，源码/产物/工具链变了或过期就点名', () => {
    const root = moduleDir();
    const input = scopeOf(root);
    const now = 1_700_000_000_000;
    const pass = issueGatePass(input, now);
    expect(gatePassProblemOf(pass, input, now + 1000)).toBeUndefined();
    expect(gatePassProblemOf(undefined, input, now)).toContain('还没有跑过自动检查');
    expect(gatePassProblemOf(pass, { ...input, toolchain: 'module-tools@1.9.0' }, now)).toContain('工具链');
    expect(gatePassProblemOf(pass, input, now + GATE_PASS_TTL_MS + 1)).toContain('过期');

    writeFileSync(join(root, 'src', 'host.ts'), 'export const a = 4;\n');
    expect(gatePassProblemOf(pass, input, now)).toContain('源码');
  });

  it('凭据绑工作区与模块', () => {
    const root = moduleDir();
    const input = scopeOf(root);
    const now = 1_700_000_000_000;
    const pass = issueGatePass(input, now);
    expect(gatePassProblemOf(pass, { ...input, workspace: '/w/other' }, now)).toContain('不是这个工作区');
    expect(gatePassProblemOf(pass, { ...input, unit: 'other' }, now)).toContain('不是这个工作区');
  });
});
