import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  moduleRuntimeIncompatibleOf,
  profileCompatibilityOf,
  profileModules,
  readInstalledModule,
  unreadableModules,
} from '../install/installed-module.js';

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

    expect(profileModules(dir).map((one) => one.unit)).toEqual(['inventory']);
    expect(unreadableModules(dir)).toEqual([]);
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

    expect(profileModules(dir)).toEqual([]);
    const unreadable = unreadableModules(dir);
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

    const read = readInstalledModule(dir, 'acme-missing');
    expect(read.kind).toBe('unknown');
    expect(read.kind === 'unknown' ? read.reason : '').toBe('找不到这个模块的文件');
    expect(unreadableModules(dir)).toHaveLength(1);
  });
});

describe('运行中的 dsh 会不会加载这个模块', () => {
  it('★ peer 钉着旧的 primitives：报出没满足的要求与 dsh 版本', () => {
    writeManifest(dir, 'mod-a', {
      name: 'mod-a',
      version: '0.3.2',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
    });
    expect(
      moduleRuntimeIncompatibleOf({ profileDir: dir, pkg: 'mod-a', dshVersion: '0.3.0-rc.1' }),
    ).toEqual({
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
    expect(
      moduleRuntimeIncompatibleOf({ profileDir: dir, pkg: 'mod-b', dshVersion: '0.3.0-rc.1' }),
    ).toBeUndefined();
    writeManifest(dir, 'mod-c', { name: 'mod-c', version: '1.0.0' });
    expect(
      moduleRuntimeIncompatibleOf({ profileDir: dir, pkg: 'mod-c', dshVersion: '0.3.0-rc.1' }),
    ).toBeUndefined();
    expect(moduleRuntimeIncompatibleOf({ profileDir: dir, pkg: 'mod-b' })).toBeUndefined();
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
    expect(
      moduleRuntimeIncompatibleOf({ profileDir: dir, pkg: 'mod-d', dshVersion: '0.3.0-rc.1' }),
    ).toBeUndefined();
    expect(profileCompatibilityOf(dir)).toEqual({ 'mod-d@0.3.2': ['0.3.0-rc.1'] });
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
    expect(
      moduleRuntimeIncompatibleOf({ profileDir: dir, pkg: 'mod-e', dshVersion: '0.3.0-rc.1' }),
    ).toMatchObject({ runtimeVersion: '0.3.0-rc.1' });
  });

  it('compatibility.json 读坏 → 当成没有豁免，不抛', () => {
    writeManifest(dir, 'mod-f', {
      name: 'mod-f',
      version: '0.3.2',
      peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
    });
    fs.writeFileSync(path.join(dir, 'compatibility.json'), '{ 这不是 JSON', 'utf8');
    expect(profileCompatibilityOf(dir)).toEqual({});
    expect(
      moduleRuntimeIncompatibleOf({ profileDir: dir, pkg: 'mod-f', dshVersion: '0.3.0-rc.1' }),
    ).toMatchObject({ runtimeVersion: '0.3.0-rc.1' });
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

    expect(unreadableModules(dir)).toEqual([]);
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

    expect(unreadableModules(dir).map((one) => one.pkg)).toEqual(['acme-missing']);
  });
});
