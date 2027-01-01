import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSupplyIndex } from '@dsh-workbench/shared/host-internal/supply';
import {
  declarationContractOf,
  shellIsolationOf,
  sitesContractOf,
  supplyIndexOf,
  unitIdsOf,
  writeToolContractOf,
} from '../contracts-runners.mjs';

const roots = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDirOf() {
  const root = mkdtempSync(join(tmpdir(), 'wb-contracts-'));
  roots.push(root);
  return root;
}

function unitPkgOf(name, unit) {
  return { dir: join(tmpdir(), name), manifest: { name, dsh: { workbench: { unit } } } };
}

describe('unitIdsOf', () => {
  it('重复单元报一条并带双方包名', () => {
    const packages = [
      unitPkgOf('@demo/a', 'shared'),
      unitPkgOf('@demo/b', 'shared'),
      unitPkgOf('@demo/c', 'solo'),
    ];
    const result = unitIdsOf(packages);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('@demo/a / @demo/b');
    expect(result.problems[0]).toContain('"shared"');
    expect(result.unitOwners.get('shared')).toEqual(['@demo/a', '@demo/b']);
    expect(result.unitOwners.get('solo')).toEqual(['@demo/c']);
  });

  it('scope 只含无关包时不报，含任一 owner 时仍报', () => {
    const packages = [unitPkgOf('@demo/a', 'shared'), unitPkgOf('@demo/b', 'shared'), unitPkgOf('@demo/c', 'solo')];
    expect(unitIdsOf(packages, new Set(['@demo/c'])).problems).toEqual([]);
    expect(unitIdsOf(packages, new Set(['@demo/a'])).problems).toHaveLength(1);
  });
});

describe('declarationContractOf', () => {
  it('落点 / 平台 / inject 不可解析 / faces / 发布目标 / peer / 脚本', () => {
    const dir = tempDirOf();
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@demo/broken' }));
    const pkg = {
      dir,
      manifest: {
        name: '@demo/broken',
        private: false,
        dsh: {
          bundle: { patch: 'patches/missing.yml' },
          client: { platform: 'weird', inject: ['@demo/nowhere'] },
          workbench: {
            apiVersion: 3,
            unit: 'broken',
            title: { zh: '演示', en: 'Demo' },
            card: null,
            tools: [],
            host: { inject: [] },
          },
          workbenchFaces: { host: 'src/host.ts' },
        },
      },
    };
    const result = declarationContractOf(pkg, { known: new Set(), packages: [] });
    expect(result.declared).toBe(true);
    expect(result.modules).toBe(true);
    expect(result.unresolved).toBe(true);
    const text = result.problems.join('\n');
    expect(text).toContain('dsh.bundle.patch 指的 patches/missing.yml 不存在');
    expect(text).toContain('dsh.client.platform 不认识');
    expect(text).toContain('dsh.client.inject 里的 "@demo/nowhere" 落不到图里任何一行');
    expect(text).toContain('dsh.workbenchFaces.host 指的文件不存在 —— src/host.ts');
    expect(text).toContain('dsh.workbenchFaces.client 没声明');
    expect(text).toContain('该包不是 private，但既未声明 publishConfig.access=public');
    expect(text).toContain('没有对 @dsh-workbench/core 的 peer 依赖');
    for (const script of ['build', 'typecheck', 'test', 'selfcheck']) {
      expect(text).toContain(`没有 ${script} 脚本`);
    }
  });

  it('没有 dsh / 有 dsh 没有 workbench：declared 与 modules 旗标', () => {
    const plain = { dir: tempDirOf(), manifest: { name: '@demo/plain' } };
    const plainResult = declarationContractOf(plain, { known: new Set(), packages: [] });
    expect(plainResult).toMatchObject({ declared: false, modules: false, unresolved: false });

    const lib = {
      dir: tempDirOf(),
      manifest: { name: '@demo/lib', dsh: { client: { platform: 'web', inject: [] } } },
    };
    const libResult = declarationContractOf(lib, { known: new Set(), packages: [] });
    expect(libResult).toMatchObject({ declared: true, modules: false, unresolved: false });
    expect(libResult.problems).toEqual([]);
  });
});

describe('sitesContractOf', () => {
  it('配方 / 源码引未声明站点、未用站点、origins 非 URL / 重复 / 归属', () => {
    const dir = tempDirOf();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(
      join(dir, 'design.json'),
      JSON.stringify({
        reads: [{ recipe: { site: 'ghost' } }],
        writes: [{ recipe: { site: 'used' } }],
      }),
    );
    writeFileSync(join(dir, 'src', 'probe.ts'), 'export function take() {\n  return SITES.phantom;\n}\n');
    const sites = {
      used: { origin: 'https://used.example' },
      idle: { origin: 'https://idle.example' },
    };
    const pkg = {
      dir,
      manifest: {
        name: '@demo/sites',
        dsh: {
          workbench: {
            host: {
              origins: [
                'not a url',
                'https://used.example/',
                'https://used.example',
                'https://stranger.example',
              ],
            },
          },
        },
      },
    };
    const result = sitesContractOf(pkg, { read: { manifest: { host: { sites } } } });
    const text = result.problems.join('\n');
    expect(text).toContain('design.json 的配方指向了未声明的站点 ghost');
    expect(text).toContain('src/probe.ts 里引用了未声明的站点 phantom（静态扫描）');
    expect(text).toContain('站点表里的 idle 没有被任何配方 / 计划 / 源码引用');
    expect(text).toContain('host.origins 里有一项不是合法 URL："not a url"');
    expect(text).toContain('host.origins 里重复了 https://used.example');
    const warnings = result.warnings.join('\n');
    expect(warnings).toContain('host.origins 里的 "https://used.example/" 会按 https://used.example 规范化');
    expect(warnings).toContain('host.origins 里的 https://stranger.example 不属于任何站点');
  });

  it('有 dynamic 站点时跳过未用条目', () => {
    const dir = tempDirOf();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src', 'scan.ts'), 'export const all = SITES;\nexport const list = Object.keys(all);\n');
    const sites = { idle: { origin: 'https://idle.example' } };
    const pkg = { dir, manifest: { name: '@demo/dynamic', dsh: { workbench: { host: {} } } } };
    const result = sitesContractOf(pkg, { read: { manifest: { host: { sites } } } });
    expect(result.problems.join('\n')).not.toContain('站点表里的 idle');
  });
});

describe('shellIsolationOf', () => {
  it('shell 包源码点名模块包 → 一条', () => {
    const dir = tempDirOf();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@dsh-workbench/core' }));
    writeFileSync(join(dir, 'src', 'spy.ts'), "export const spy = 'dsh-workbench-module-probe';\n");
    const result = shellIsolationOf([{ dir, manifest: { name: '@dsh-workbench/core' } }], { root: dir });
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('@dsh-workbench/core:');
    expect(result.problems[0]).toContain('点名了模块包 dsh-workbench-module-probe');
  });

  it('没有 shell 包时不报', () => {
    expect(shellIsolationOf([{ dir: tempDirOf(), manifest: { name: '@demo/other' } }], { root: process.cwd() }).problems).toEqual([]);
  });
});

describe('supplyIndexOf', () => {
  it('同名插件来自不同包：与 buildSupplyIndex 同问题', () => {
    const declarations = [
      {
        id: '@demo/a',
        needs: [{ kind: 'extension', name: 'probe-plugin', sources: [{ kind: 'npm', package: 'one' }] }],
      },
      {
        id: '@demo/b',
        needs: [{ kind: 'extension', name: 'probe-plugin', sources: [{ kind: 'npm', package: 'two' }] }],
      },
    ];
    const expected = buildSupplyIndex(declarations).problems;
    expect(expected.length).toBeGreaterThan(0);
    expect(supplyIndexOf(declarations).problems).toEqual(expected);
  });

  it('缺 needs 的声明不报', () => {
    expect(supplyIndexOf([{ id: '@demo/empty' }]).problems).toEqual([]);
  });
});

describe('writeToolContractOf', () => {
  it('无 client.js 产物 → 一条', async () => {
    const dir = tempDirOf();
    const manifest = { tools: [{ name: 'workbench_demo_write', writes: true }] };
    const ctx = {
      read: { manifest },
      mounted: {},
      mountError: undefined,
      probe: undefined,
    };
    const result = await writeToolContractOf({ dir, manifest: { name: '@demo/write' } }, ctx);
    expect(result.problems.join('\n')).toContain('没有客户端产物 client.js');
  });

  it('有写工具但宿主面挂不上 → 一条', async () => {
    const dir = tempDirOf();
    const manifest = { tools: [{ name: 'workbench_demo_write', writes: true }] };
    const ctx = { read: { manifest }, mounted: undefined, mountError: undefined, probe: undefined };
    const result = await writeToolContractOf({ dir, manifest: { name: '@demo/write' } }, ctx);
    expect(result.problems.join('\n')).toContain('清单里有写入工具，但宿主面无法挂载');
  });
});
