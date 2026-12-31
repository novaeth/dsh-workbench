import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rosterOf } from '../install/installed-module.js';

let dir = '';

function writeManifest(profileDir: string, pkg: string, value: unknown): void {
  const target = path.join(profileDir, 'node_modules', pkg);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify(value), 'utf8');
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-installed-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('已安装模块的读取', () => {
  it('读得出来：进已装清单，不进「读不出来」那份', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { 'acme-inventory': '1.0.0' } }),
      'utf8',
    );
    writeManifest(dir, 'acme-inventory', { name: 'acme-inventory', version: '1.0.0', dsh: { workbench: { unit: 'inventory' } } });

    expect(rosterOf(dir).modules().map((one) => one.unit)).toEqual(['inventory']);
    expect(rosterOf(dir).unreadable()).toEqual([]);
  });

  it('npmrc 的 scope 源与读法同一套：空格、引号与环境变量都认', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { '@demo/inventory': '1.0.0' } }),
      'utf8',
    );
    writeManifest(dir, '@demo/inventory', {
      name: '@demo/inventory',
      version: '1.0.0',
      dsh: { workbench: { unit: 'inventory' } },
    });
    fs.writeFileSync(
      path.join(dir, '.npmrc'),
      '@demo:registry = "https://scope.example/${DSH_WB_NPM_TEST_REGISTRY}/"\n',
      'utf8',
    );
    const previous = process.env['DSH_WB_NPM_TEST_REGISTRY'];
    process.env['DSH_WB_NPM_TEST_REGISTRY'] = 'team';
    try {
      expect(rosterOf(dir).packageOf('@demo/inventory').registry).toBe('https://scope.example/team/');
    } finally {
      if (previous === undefined) delete process.env['DSH_WB_NPM_TEST_REGISTRY'];
      else process.env['DSH_WB_NPM_TEST_REGISTRY'] = previous;
    }
  });

  it('★ 声明了但 package.json 坏了：不再悄悄消失，而是带着原因出现在「读不出来」清单里', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { 'acme-broken': '1.0.0' } }),
      'utf8',
    );
    const target = path.join(dir, 'node_modules', 'acme-broken');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'package.json'), '{ 这不是 JSON', 'utf8');

    expect(rosterOf(dir).modules()).toEqual([]);
    const unreadable = rosterOf(dir).unreadable();
    expect(unreadable).toHaveLength(1);
    expect(unreadable[0]?.pkg).toBe('acme-broken');
    expect(unreadable[0]?.reason).not.toBe('');
  });

  it('★ 包根本没安装：说清楚是找不到文件，不是含糊的读不到', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { 'acme-missing': '1.0.0' } }),
      'utf8',
    );

    const read = rosterOf(dir).packageOf('acme-missing').module;
    expect(read.kind).toBe('unknown');
    expect(read.kind === 'unknown' ? read.reason : '').toBe('找不到这个模块的文件');
    expect(rosterOf(dir).unreadable()).toHaveLength(1);
  });
});

describe('运行中的 dsh 会不会加载这个模块', () => {
  it('★ peer 钉着旧的 primitives：报出没满足的要求与 dsh 版本', () => {
    writeManifest(dir, 'mod-a', {
      name: 'mod-a',
      version: '0.3.2',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
    });
    expect(rosterOf(dir).incompatibleOf('mod-a', '0.3.0-rc.1')).toEqual({
      requirements: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
      runtimeVersion: '0.3.0-rc.1',
    });
  });

  it('兼容、没写要求、读不到 dsh 版本 → 都不报不兼容', () => {
    writeManifest(dir, 'mod-b', {
      name: 'mod-b',
      version: '1.0.0',
      peerDependencies: { '@deepseek-ai/dsh': '>=0.3.0-rc.1' },
    });
    expect(rosterOf(dir).incompatibleOf('mod-b', '0.3.0-rc.1')).toBeUndefined();
    writeManifest(dir, 'mod-c', { name: 'mod-c', version: '1.0.0' });
    expect(rosterOf(dir).incompatibleOf('mod-c', '0.3.0-rc.1')).toBeUndefined();
    expect(rosterOf(dir).incompatibleOf('mod-b')).toBeUndefined();
  });

  it('★ 精确版本豁免：compatibility.json 里写了这一对，就不算 dsh 拦它', () => {
    writeManifest(dir, 'mod-d', {
      name: 'mod-d',
      version: '0.3.2',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
    });
    fs.writeFileSync(
      path.join(dir, 'compatibility.json'),
      JSON.stringify({ 'mod-d@0.3.2': ['0.3.0-rc.1'] }),
      'utf8',
    );
    expect(rosterOf(dir).incompatibleOf('mod-d', '0.3.0-rc.1')).toBeUndefined();
    expect(rosterOf(dir).compatibility).toEqual({ 'mod-d@0.3.2': ['0.3.0-rc.1'] });
  });

  it('豁免的是另一个 dsh 版本就不算数', () => {
    writeManifest(dir, 'mod-e', {
      name: 'mod-e',
      version: '0.3.2',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
    });
    fs.writeFileSync(
      path.join(dir, 'compatibility.json'),
      JSON.stringify({ 'mod-e@0.3.2': ['0.2.2'] }),
      'utf8',
    );
    expect(rosterOf(dir).incompatibleOf('mod-e', '0.3.0-rc.1')).toMatchObject({ runtimeVersion: '0.3.0-rc.1' });
  });

  it('compatibility.json 读坏 → 当成没有豁免，不抛', () => {
    writeManifest(dir, 'mod-f', {
      name: 'mod-f',
      version: '0.3.2',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
    });
    fs.writeFileSync(path.join(dir, 'compatibility.json'), '{ 这不是 JSON', 'utf8');
    expect(rosterOf(dir).compatibility).toEqual({});
    expect(rosterOf(dir).incompatibleOf('mod-f', '0.3.0-rc.1')).toMatchObject({ runtimeVersion: '0.3.0-rc.1' });
  });

  it('★ 稳定区间也收预发布 dsh 版本：>=0.2.0 与 0.2.2-rc.5 视为满足', () => {
    writeManifest(dir, 'mod-g', {
      name: 'mod-g',
      version: '1.0.0',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '>=0.2.0' },
    });
    expect(rosterOf(dir).incompatibleOf('mod-g', '0.2.2-rc.5')).toBeUndefined();
  });
});

describe('dsh 自带的 bundle', () => {
  it('★ 只写在 dsh.profile.bundles、不在 dependencies 里的，不算「装了但读不出来」', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        dependencies: {},
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
      }),
      'utf8',
    );

    expect(rosterOf(dir).unreadable()).toEqual([]);
  });

  it('同样的清单里只要有一个真依赖读不到，仍然报它、不报内置包', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        dependencies: { 'acme-missing': '1.0.0' },
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
      }),
      'utf8',
    );

    expect(rosterOf(dir).unreadable().map((one) => one.pkg)).toEqual(['acme-missing']);
  });
});

describe('清单归一化后的 bundles 与 dependencies 是同一份读法', () => {
  it('★ 只在 dsh.profile.bundles 里声明的模块照样进已装清单，declaresPackage 也认它', () => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: {}, dsh: { profile: { bundles: ['acme-bundle'] } } }),
      'utf8',
    );
    writeManifest(dir, 'acme-bundle', {
      name: 'acme-bundle',
      version: '1.0.0',
      dsh: { workbench: { unit: 'bundle-unit' } },
    });

    const roster = rosterOf(dir);
    expect(roster.modules().map((one) => one.unit)).toEqual(['bundle-unit']);
    expect(roster.declaresPackage('acme-bundle')).toBe(true);
    expect(roster.declaresPackage('acme-other')).toBe(false);
  });
});
