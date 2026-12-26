import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  manifestAt,
  packageRosterOf,
  packageWorkspaceRootOf,
  scopedPackagesOf,
  scopedRosterOf,
} from '../roster.js';

let root = '';
let savedRoot: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-roster-'));
  savedRoot = process.env.DSH_WB_ROOT;
  delete process.env.DSH_WB_ROOT;
});

afterEach(() => {
  if (savedRoot === undefined) delete process.env.DSH_WB_ROOT;
  else process.env.DSH_WB_ROOT = savedRoot;
  rmSync(root, { recursive: true, force: true });
});

function manifest(at: string, body: Record<string, unknown>): void {
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'package.json'), JSON.stringify(body));
}

function workspace(at: string, patterns: readonly string[]): void {
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'pnpm-workspace.yaml'), `packages:\n${patterns.map((one) => `  - "${one}"`).join('\n')}\n`);
}

function module(at: string, unit: string, name = `@demo/module-${unit}`): void {
  manifest(at, { name, version: '0.0.0', dsh: { workbench: { unit } } });
}

function namesOf(packages: readonly { readonly manifest: Record<string, unknown> }[]): string[] {
  return packages.map((pkg) => String(pkg.manifest['name'])).sort();
}

describe('manifestAt', () => {
  it('读 package.json；没有或坏了给 undefined', () => {
    expect(manifestAt(join(root, 'missing'))).toBeUndefined();
    manifest(root, { name: '@demo/root' });
    expect(manifestAt(root)?.['name']).toBe('@demo/root');
    writeFileSync(join(root, 'package.json'), '{ 这不是 JSON');
    expect(manifestAt(root)).toBeUndefined();
  });
});

describe('显式工作区（DIY 侧）', () => {
  it('只看显式 root 与它的 workspace 声明，不向上找、不看 env、不猜 packages/', () => {
    manifest(root, { name: '@demo/root' });
    workspace(root, ['modules/*']);
    module(join(root, 'modules', 'demo'), 'demo');
    module(join(root, 'packages', 'legacy'), 'legacy');
    const parent = join(root, '..');
    process.env.DSH_WB_ROOT = join(root, 'elsewhere');
    const roster = packageRosterOf({ start: root, locate: 'explicit' });
    expect(namesOf(roster.packages)).toEqual(['@demo/module-demo', '@demo/root']);
    expect(roster.packages.some((pkg) => pkg.dir === parent)).toBe(false);
  });

  it('没有 workspace 声明时只看 root，不猜 packages/*', () => {
    manifest(root, { name: '@demo/root' });
    module(join(root, 'packages', 'hidden'), 'hidden');
    const roster = packageRosterOf({ start: root, locate: 'explicit' });
    expect(namesOf(roster.packages)).toEqual(['@demo/root']);
  });

  it('unit 非空才算模块；dsh.workbench: {} 与空白 unit 不算', () => {
    manifest(root, { name: '@demo/root', dsh: { workbench: { unit: 'rootmod' } } });
    workspace(root, ['modules/*']);
    manifest(join(root, 'modules', 'empty'), { name: '@demo/empty', dsh: { workbench: {} } });
    manifest(join(root, 'modules', 'blank'), { name: '@demo/blank', dsh: { workbench: { unit: '   ' } } });
    module(join(root, 'modules', 'demo'), 'demo');
    const roster = packageRosterOf({ start: root, locate: 'explicit' });
    expect(roster.packages).toHaveLength(4);
    expect(namesOf(roster.modulePackages({ requireUnit: true }))).toEqual([
      '@demo/module-demo',
      '@demo/root',
    ]);
  });

  it('DIY 侧 modulePackages(requireUnit) 按 unit 排序', () => {
    manifest(root, { name: '@demo/root' });
    workspace(root, ['modules/*']);
    module(join(root, 'modules', 'one'), 'zeta', '@demo/a');
    module(join(root, 'modules', 'two'), 'alpha', '@demo/z');
    const roster = packageRosterOf({ start: root, locate: 'explicit' });
    expect(roster.modulePackages({ requireUnit: true }).map((pkg) => pkg.manifest['name'])).toEqual([
      '@demo/z',
      '@demo/a',
    ]);
  });

  it('没有 name 的包也在清单里，unit 过滤不看包名', () => {
    manifest(root, { dsh: { workbench: { unit: 'nameless' } } });
    const roster = packageRosterOf({ start: root, locate: 'explicit' });
    expect(roster.modulePackages({ requireUnit: true })).toHaveLength(1);
  });
});

describe('向上寻找工作区（check 侧）', () => {
  it('从包目录向上找 pnpm-workspace.yaml，并纳入 root 与工作区根', () => {
    manifest(root, { name: '@demo/root' });
    workspace(root, ['modules/*']);
    const mod = join(root, 'modules', 'demo');
    module(mod, 'demo');
    const roster = packageRosterOf({ start: mod, locate: 'cwd' });
    expect(namesOf(roster.packages)).toEqual(['@demo/module-demo', '@demo/root']);
    expect(packageWorkspaceRootOf(mod, { locate: 'cwd' })).toBe(root);
  });

  it('嵌套工作区就近认内层', () => {
    workspace(root, ['outer/*']);
    module(join(root, 'outer', 'outer-pkg'), 'outer');
    const inner = join(root, 'inner');
    workspace(inner, ['inner/*']);
    module(join(inner, 'inner', 'inner-pkg'), 'inner');
    expect(packageWorkspaceRootOf(join(inner, 'inner', 'inner-pkg'), { locate: 'cwd' })).toBe(inner);
  });

  it('没有声明时退回 packages/* legacy', () => {
    const legacy = join(root, 'packages', 'one');
    module(legacy, 'one');
    const roster = packageRosterOf({ start: legacy, locate: 'cwd' });
    expect(namesOf(roster.packages)).toEqual(['@demo/module-one']);
  });

  it('DSH_WB_ROOT 指向隔离目录时只认那里', () => {
    workspace(root, ['modules/*']);
    module(join(root, 'modules', 'demo'), 'demo');
    const isolated = join(root, 'isolated');
    workspace(isolated, ['mods/*']);
    module(join(isolated, 'mods', 'iso'), 'iso');
    process.env.DSH_WB_ROOT = isolated;
    const roster = packageRosterOf({ start: root, locate: 'cwd' });
    expect(namesOf(roster.packages)).toEqual(['@demo/module-iso']);
    expect(packageWorkspaceRootOf(root, { locate: 'cwd' })).toBe(isolated);
  });

  it('root 同时被 workspace 声明命中时按 realpath 去重', () => {
    manifest(root, { name: '@demo/root', dsh: { workbench: { unit: 'rootmod' } } });
    workspace(root, ['.']);
    const roster = packageRosterOf({ start: root, locate: 'cwd' });
    expect(roster.packages).toHaveLength(1);
    expect(namesOf(roster.modulePackages())).toEqual(['@demo/root']);
  });

  it('符号链接指向同一包时只留一份', () => {
    workspace(root, ['apps/*']);
    module(join(root, 'apps', 'one'), 'one');
    symlinkSync(join(root, 'apps', 'one'), join(root, 'apps', 'alias'), 'junction');
    const roster = packageRosterOf({ start: root, locate: 'cwd' });
    expect(roster.packages.filter((pkg) => pkg.manifest['name'] === '@demo/module-one')).toHaveLength(1);
  });

  it('check 侧仍过滤没名字的包；modulePackages 按存在判定，不要求 unit', () => {
    manifest(root, { name: '@demo/root' });
    workspace(root, ['modules/*']);
    manifest(join(root, 'modules', 'nameless'), { dsh: { workbench: { unit: 'x' } } });
    manifest(join(root, 'modules', 'empty'), { name: '@demo/empty', dsh: { workbench: {} } });
    module(join(root, 'modules', 'demo'), 'demo');
    const roster = packageRosterOf({ start: root, locate: 'cwd' });
    expect(namesOf(roster.packages)).not.toContain(undefined);
    expect(namesOf(roster.modulePackages())).toEqual(['@demo/empty', '@demo/module-demo']);
    expect(namesOf(roster.modulePackages({ requireUnit: true }))).toEqual(['@demo/module-demo']);
  });

  it('声明了 packages 却读不出条目时报错，并带上文件路径', () => {
    writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: null\n');
    expect(() => packageRosterOf({ start: root, locate: 'cwd' })).toThrow(
      'pnpm-workspace.yaml 里有 packages 但没有解析出任何条目',
    );
    expect(() => packageRosterOf({ start: root, locate: 'explicit' })).not.toThrow();
  });
});

describe('按包名 Set 过滤', () => {
  it('scopedRosterOf / scopedPackagesOf 只留 Set 里的包；undefined 返回原样', () => {
    manifest(root, { name: '@demo/root' });
    workspace(root, ['modules/*']);
    module(join(root, 'modules', 'a'), 'a', '@demo/a');
    module(join(root, 'modules', 'b'), 'b', '@demo/b');
    const roster = packageRosterOf({ start: root, locate: 'cwd' });
    const scope = new Set(['@demo/a']);
    expect(namesOf(scopedRosterOf(roster, scope).packages)).toEqual(['@demo/a']);
    expect(namesOf(scopedPackagesOf(roster.packages, scope))).toEqual(['@demo/a']);
    expect(scopedRosterOf(roster, undefined)).toBe(roster);
    expect(scopedPackagesOf(roster.packages, undefined)).toBe(roster.packages);
  });
});
