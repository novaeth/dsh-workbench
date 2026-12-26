import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverModulePackages, discoverPackages, manifestOf } from '../discover.mjs';
import { scopedPackages } from '../scope.mjs';

let root = '';
let savedRoot;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-module-tools-discover-'));
  savedRoot = process.env.DSH_WB_ROOT;
  delete process.env.DSH_WB_ROOT;
});

afterEach(() => {
  if (savedRoot === undefined) delete process.env.DSH_WB_ROOT;
  else process.env.DSH_WB_ROOT = savedRoot;
  rmSync(root, { recursive: true, force: true });
});

function manifest(at, body) {
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'package.json'), JSON.stringify(body));
}

function workspace(at, patterns) {
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'pnpm-workspace.yaml'), ['packages:', ...patterns.map((one) => `  - "${one}"`)].join('\n') + '\n');
}

describe('模块发现（check 侧）', () => {
  it('看得到 dsh.workbench: {}，看不到没有名字的包与工作区根（除非它也声明 workbench）', () => {
    manifest(root, { name: '@demo/root', version: '0.0.0' });
    workspace(root, ['modules/*']);
    manifest(join(root, 'modules', 'empty'), { name: '@demo/empty', dsh: { workbench: {} } });
    manifest(join(root, 'modules', 'demo'), { name: '@demo/demo', dsh: { workbench: { unit: 'demo' } } });
    manifest(join(root, 'modules', 'nameless'), { dsh: { workbench: { unit: 'x' } } });
    expect(discoverPackages({ root }).map((pkg) => pkg.manifest.name).sort()).toEqual([
      '@demo/demo',
      '@demo/empty',
      '@demo/root',
    ]);
    expect(discoverModulePackages({ root }).map((pkg) => pkg.manifest.name).sort()).toEqual([
      '@demo/demo',
      '@demo/empty',
    ]);
  });

  it('没有 workspace 声明时退回 packages/* legacy', () => {
    const one = join(root, 'packages', 'one');
    manifest(one, { name: '@demo/one' });
    expect(discoverPackages({ root: one }).map((pkg) => pkg.manifest.name)).toEqual(['@demo/one']);
  });

  it('scope 仍按包名 Set 过滤；manifestOf 原样读清单', () => {
    manifest(root, { name: '@demo/root' });
    workspace(root, ['modules/*']);
    manifest(join(root, 'modules', 'a'), { name: '@demo/a' });
    manifest(join(root, 'modules', 'b'), { name: '@demo/b' });
    const packages = discoverPackages({ root });
    expect(scopedPackages(packages, new Set(['@demo/a'])).map((pkg) => pkg.manifest.name)).toEqual([
      '@demo/a',
    ]);
    expect(manifestOf(join(root, 'modules', 'a'))?.name).toBe('@demo/a');
  });
});
