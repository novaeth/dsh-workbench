import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { moduleRowsIn } from '@dsh-workbench/shared/host-internal/profile';
import { releaseWorkbenchModuleRows, restoreWorkbenchModuleRows } from '../workbench/workbench-module-rows';

const SHELL = '@dsh-workbench/core';

const ROWS = `- insert:
    - id: wb-hello
      name: '@dsh-workbench/module-hello'
`;

const PATCH = `- id: ui-theme
  config:
    preference: dark

${ROWS}`;

const dirs: string[] = [];

function profile(bundles: readonly string[], patch = PATCH): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-module-rows-'));
  dirs.push(dir);
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify({ name: 'p', dsh: { profile: { bundles } } }, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(join(dir, 'cordis.patch.yml'), patch, 'utf8');
  return dir;
}

function patchOf(dir: string): string {
  return readFileSync(join(dir, 'cordis.patch.yml'), 'utf8');
}

describe('工作台卸载时把模块行一起停掉', () => {
  it('★ bundle 还在：一个字节都不动（正常重启）', () => {
    const dir = profile([SHELL]);
    expect(releaseWorkbenchModuleRows({ profileDir: dir })).toBe(false);
    expect(patchOf(dir)).toBe(PATCH);
  });

  it('★ bundle 被摘掉：模块行停掉，重新启用时恢复', () => {
    const dir = profile([]);
    expect(releaseWorkbenchModuleRows({ profileDir: dir })).toBe(true);
    const disabled = patchOf(dir);
    expect(disabled).toContain('disabled: true');
    expect(moduleRowsIn(disabled)).toHaveLength(1);
    expect(restoreWorkbenchModuleRows({ profileDir: dir })).toBe(true);
    const restored = patchOf(dir);
    expect(restored).not.toContain('disabled: true');
    expect(restored.split('workbenchSeam').length - 1).toBe(1);
  });

  it('★ workbench 行被禁用（bundle 还选着）：也算不要了', () => {
    const dir = profile([SHELL], `${PATCH}- id: workbench
  disabled: true
`);
    expect(releaseWorkbenchModuleRows({ profileDir: dir })).toBe(true);
    expect(patchOf(dir)).toContain('disabled: true');
  });

  it('★ flow 风格的模块行也能停掉再恢复', () => {
    const flow = "- insert: [{ id: wb-hello, name: '@dsh-workbench/module-hello' }]\n";
    const dir = profile([], flow);
    expect(releaseWorkbenchModuleRows({ profileDir: dir })).toBe(true);
    expect(patchOf(dir)).toContain('disabled: true');
    expect(moduleRowsIn(patchOf(dir))).toHaveLength(1);
    expect(restoreWorkbenchModuleRows({ profileDir: dir })).toBe(true);
    const restored = patchOf(dir);
    expect(restored).not.toContain('disabled: true');
    expect(restored.split('workbenchSeam').length - 1).toBe(1);
  });

  it('已经是停掉的：不重复写', () => {
    const dir = profile([]);
    expect(releaseWorkbenchModuleRows({ profileDir: dir })).toBe(true);
    expect(releaseWorkbenchModuleRows({ profileDir: dir })).toBe(false);
  });

  it('没有模块行 / 没有 patch / 没有 profile：不动', () => {
    const empty = profile([]);
    writeFileSync(join(empty, 'cordis.patch.yml'), '- id: ui-theme\n  config: {}\n', 'utf8');
    expect(releaseWorkbenchModuleRows({ profileDir: empty })).toBe(false);
    expect(releaseWorkbenchModuleRows({ profileDir: null })).toBe(false);
    const missing = mkdtempSync(join(tmpdir(), 'wb-module-rows-'));
    dirs.push(missing);
    writeFileSync(join(missing, 'package.json'), '{"dsh":{"profile":{"bundles":[]}}}\n', 'utf8');
    expect(releaseWorkbenchModuleRows({ profileDir: missing })).toBe(false);
  });
});

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
