import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readUserRegistries, setUserRegistry } from '@dsh-workbench/shared/host-internal/supply';
import { packageRegistryAction, parsePackageRegistryAction } from '../model/market-routes/package-registry-act';

const dirs: string[] = [];

function tempProfile(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-package-registry-'));
  dirs.push(root);
  return root;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('包注册表写入的参数', () => {
  it('★ 补上结尾斜杠；null 表示清除', () => {
    expect(parsePackageRegistryAction({ pkg: '@a/mod', registry: 'https://r.example' })).toEqual({
      pkg: '@a/mod',
      registry: 'https://r.example/',
    });
    expect(parsePackageRegistryAction({ pkg: '@a/mod', registry: null })).toEqual({
      pkg: '@a/mod',
      registry: null,
    });
  });

  it('拒绝非 http(s)、凭据和空包名', () => {
    for (const registry of ['ftp://r.example/', 'https://u:p@r.example/']) {
      expect(() => parsePackageRegistryAction({ pkg: '@a/mod', registry })).toThrow();
    }
    expect(() => parsePackageRegistryAction({ pkg: ' ', registry: null })).toThrow();
  });
});

describe('包注册表写入的边界', () => {
  it('★ registry 装的模块：写入用户覆盖并回生效值', async () => {
    const root = tempProfile();
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => '^1.0.0',
      installed: () => ({ version: '1.0.0' }),
      workbench: () => undefined,
      effective: (pkg) => readUserRegistries(root)[pkg],
    });

    await action.handle({ pkg: '@a/mod', registry: 'https://new.example' });

    expect(readUserRegistries(root)).toEqual({ '@a/mod': 'https://new.example/' });
  });

  it('★ 清除覆盖：null 删掉用户那一层', async () => {
    const root = tempProfile();
    setUserRegistry(root, '@a/mod', 'https://mine.example/');
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => '^1.0.0',
      installed: () => ({ version: '1.0.0' }),
      workbench: () => undefined,
      effective: () => undefined,
    });

    const result = await action.handle({ pkg: '@a/mod', registry: null });

    expect(readUserRegistries(root)).toEqual({});
    expect(result).toEqual({ ok: true, registry: null });
  });

  it('Git 装的模块：拒绝改注册表', async () => {
    const root = tempProfile();
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => 'git+ssh://git@example.com/a/mod.git#main',
      installed: () => ({ version: '1.0.0' }),
      workbench: () => undefined,
      effective: () => undefined,
    });

    await expect(action.handle({ pkg: '@a/mod', registry: 'https://new.example' })).rejects.toThrow(
      '更新不经过包注册表',
    );
  });

  it('★ scp 写法的 Git 装的模块：同样拒绝改注册表', async () => {
    const root = tempProfile();
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => 'git@github.com:someone/mod.git',
      installed: () => ({ version: '1.0.0' }),
      workbench: () => undefined,
      effective: () => undefined,
    });

    await expect(action.handle({ pkg: '@a/mod', registry: 'https://new.example' })).rejects.toThrow(
      '更新不经过包注册表',
    );
  });

  it('本地 link 的工作台：拒绝改注册表', async () => {
    const root = tempProfile();
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => 'link:/Users/x/core',
      installed: () => undefined,
      workbench: () => ({ version: '1.7.3', local: true }),
      effective: () => undefined,
    });

    await expect(action.handle({ pkg: '@dsh-workbench/core', registry: 'https://new.example' })).rejects.toThrow(
      '更新不经过包注册表',
    );
  });

  it('托管 link 的工作台：允许改注册表', async () => {
    const root = tempProfile();
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => 'link:.dsh-workbench/current/node_modules/@dsh-workbench/core',
      installed: () => undefined,
      workbench: () => ({ version: '1.7.3' }),
      effective: (pkg) => readUserRegistries(root)[pkg],
    });

    const result = await action.handle({ pkg: '@dsh-workbench/core', registry: 'https://new.example' });

    expect(result).toEqual({ ok: true, registry: 'https://new.example/' });
  });

  it('★ registry 装的插件：允许写入覆盖，回的是这次写的源', async () => {
    const root = tempProfile();
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => undefined,
      installed: () => undefined,
      workbench: () => undefined,
      plugin: () => ({ registry: 'https://old.example/' }),
      effective: (pkg) => readUserRegistries(root)[pkg],
    });

    const result = await action.handle({ pkg: 'opencli-plugin-inventory', registry: 'https://new.example' });

    expect(readUserRegistries(root)).toEqual({ 'opencli-plugin-inventory': 'https://new.example/' });
    expect(result).toEqual({ ok: true, registry: 'https://new.example/' });
  });

  it('本地插件：拒绝改注册表', async () => {
    const root = tempProfile();
    const action = packageRegistryAction({
      profileDir: root,
      specOf: () => undefined,
      installed: () => undefined,
      workbench: () => undefined,
      plugin: () => ({ local: true }),
      effective: () => undefined,
    });

    await expect(
      action.handle({ pkg: 'opencli-plugin-local', registry: 'https://new.example' }),
    ).rejects.toThrow('更新不经过包注册表');
  });
});
