import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPublicRegistry, releaseTargetOf } from '../release/release-plan.mjs';
import { configuredRegistryOf, registryInfoOf } from '../release/release-target.mjs';
import { normalizeRegistry } from '../release/release-util.mjs';

const roots = [];

function tempDir(prefix = 'wb-release-target-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

function optionsOf(values = {}) {
  return {
    has: (name) => values[name] === true,
    value: (name) => (typeof values[name] === 'string' ? values[name] : undefined),
  };
}

function writeNpmrc(dir, text) {
  const file = join(dir, '.npmrc');
  writeFileSync(file, text);
  return file;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('release-util normalizeRegistry 与公共源判定', () => {
  it('按地址语义归一并判断公共源', () => {
    expect(normalizeRegistry('')).toBe('');
    expect(normalizeRegistry('https://REGISTRY.NPMJS.ORG:443')).toBe('https://registry.npmjs.org/');
    expect(normalizeRegistry('https://registry.npmmirror.com')).toBe('https://registry.npmmirror.com/');
    expect(isPublicRegistry('https://REGISTRY.NPMJS.ORG:443')).toBe(true);
    expect(isPublicRegistry('https://registry.npmmirror.com')).toBe(true);
    expect(isPublicRegistry('https://npm.demo.test/')).toBe(false);
    expect(isPublicRegistry('')).toBe(false);
  });

  it('--registry 的大写或默认端口仍判为公共目标', () => {
    const base = { manifest: { name: '@demo/pkg' }, registryConfigured: '' };
    expect(
      releaseTargetOf({ ...base, asked: undefined, flags: { registry: 'https://REGISTRY.NPMJS.ORG:443' } }),
    ).toBe('public');
    expect(releaseTargetOf({ ...base, asked: undefined, flags: { registry: 'https://npm.demo.test' } })).toBe('team');
  });
});

describe('configuredRegistryOf 与 registryInfoOf 读 shared 的 .npmrc 规则', () => {
  it('优先级：环境变量 → publishConfig → 项目 .npmrc（含去引号与展开环境变量）', () => {
    const dir = tempDir();
    const child = join(dir, 'packages', 'demo');
    mkdirSync(child, { recursive: true });
    writeNpmrc(dir, '@demo:registry="https://SCOPE.Example/${TEAM}"\n//scope.example/:_authToken=${TOKEN}\n');
    const manifest = { name: '@demo/pkg' };
    vi.stubEnv('TEAM', 'team');
    vi.stubEnv('NPM_CONFIG_USERCONFIG', join(dir, 'missing'));
    expect(configuredRegistryOf(child, manifest)).toBe('https://scope.example/team/');

    const withConfig = { ...manifest, publishConfig: { registry: 'https://CONFIG.EXAMPLE:443/npm' } };
    expect(configuredRegistryOf(child, withConfig)).toBe('https://config.example/npm/');

    vi.stubEnv('DSH_WB_PUBLISH_REGISTRY', 'https://ENV.EXAMPLE/npm');
    expect(configuredRegistryOf(child, withConfig)).toBe('https://env.example/npm/');
  });

  it('没有项目 .npmrc 时退回 userconfig', () => {
    const dir = tempDir();
    const user = writeNpmrc(tempDir('wb-release-user-'), 'registry="https://USER.EXAMPLE/npm"\n');
    vi.stubEnv('NPM_CONFIG_USERCONFIG', user);
    expect(configuredRegistryOf(join(dir, 'pkg'), { name: 'demo' })).toBe('https://user.example/npm/');
  });

  it('team 目标取项目 .npmrc 的 scope 源，带凭据时传 --userconfig', () => {
    const dir = tempDir();
    const file = writeNpmrc(
      dir,
      ['registry=https://general.example/npm', '@demo:registry=https://SCOPE.Example/${TEAM}', '//scope.example/:_authToken="${TOKEN}"'].join('\n'),
    );
    vi.stubEnv('TEAM', 'team');
    vi.stubEnv('TOKEN', 'secret');
    vi.stubEnv('NPM_CONFIG_USERCONFIG', join(dir, 'missing'));
    const manifest = { name: '@demo/pkg' };
    const info = registryInfoOf(dir, manifest, optionsOf({}), 'team', undefined);
    expect(info).toMatchObject({
      target: 'team',
      kind: 'registry',
      name: '@demo/pkg',
      registry: 'https://scope.example/team/',
      access: 'restricted',
      npmrc: file,
    });
  });

  it('public 目标拒绝团队源；团队目标拒绝公共源；缺配置时要求先配源', () => {
    const dir = tempDir();
    writeNpmrc(dir, 'registry=https://npm.demo.test/npm\n');
    vi.stubEnv('NPM_CONFIG_USERCONFIG', join(dir, 'missing'));
    const manifest = { name: 'demo' };
    expect(() => registryInfoOf(dir, manifest, optionsOf({ '--registry': 'https://npm.demo.test' }), 'public', undefined)).toThrow(
      /public 目标需要公网源/,
    );
    expect(() =>
      registryInfoOf(dir, manifest, optionsOf({ '--registry': 'https://REGISTRY.NPMJS.ORG:443' }), 'team', undefined),
    ).toThrow(/该源是公共 npm/);
    const empty = tempDir();
    expect(() => registryInfoOf(empty, manifest, optionsOf({}), 'team', undefined)).toThrow(/尚未配置团队源/);
  });

  it('--npmrc 显式指定文件：不存在报错，存在则照用并展开变量', () => {
    const dir = tempDir();
    const manifest = { name: '@demo/pkg' };
    expect(() => registryInfoOf(dir, manifest, optionsOf({ '--npmrc': join(dir, 'nope') }), 'team', undefined)).toThrow(
      /--npmrc 指向的文件不存在/,
    );
    const file = writeNpmrc(dir, '@demo:registry=https://${HOST}/npm\n');
    vi.stubEnv('HOST', 'private.example');
    const info = registryInfoOf(dir, manifest, optionsOf({ '--npmrc': file }), 'team', undefined);
    expect(info.registry).toBe('https://private.example/npm/');
    expect(info.npmrc).toBe(file);
  });

  it('public 目标默认用 npmjs 源，访问级别默认 public', () => {
    const dir = tempDir();
    vi.stubEnv('NPM_CONFIG_USERCONFIG', join(dir, 'missing'));
    const info = registryInfoOf(dir, { name: 'demo' }, optionsOf({}), 'public', undefined);
    expect(info).toMatchObject({ target: 'public', registry: 'https://registry.npmjs.org/', access: 'public' });
    expect(info.npmrc).toBeUndefined();
  });
});
