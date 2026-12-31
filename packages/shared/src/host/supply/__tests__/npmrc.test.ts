import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  npmrcEntries,
  npmrcHasAuth,
  npmrcRegistryLineOf,
  npmrcRegistryOf,
  npmrcUserConfigPath,
  npmrcValueOf,
  removeRegistry,
  setRegistry,
} from '../npm/npmrc.js';

describe('npmrc 条目解析', () => {
  it('跳过空行、注释与空值，去掉键两侧空白', () => {
    const text = '# comment\n; other\n\nregistry = https://r.example/\nempty=\nnoeq\n//r.example/:_authToken=abc\n';
    expect(npmrcEntries(text)).toEqual([
      { key: 'registry', value: 'https://r.example/' },
      { key: '//r.example/:_authToken', value: 'abc' },
    ]);
  });

  it('值可以去引号并展开环境变量', () => {
    expect(npmrcValueOf('"secret"')).toBe('secret');
    expect(npmrcValueOf("'secret'")).toBe('secret');
    expect(npmrcValueOf('${TOKEN}', { TOKEN: 'abc' })).toBe('abc');
    expect(npmrcValueOf('"${TOKEN}"', { TOKEN: 'abc' })).toBe('abc');
    expect(npmrcValueOf('${MISSING}', {})).toBe('${MISSING}');
    expect(npmrcValueOf('plain')).toBe('plain');
  });

  it('认得出凭据字段', () => {
    expect(npmrcHasAuth('//r.example/:_authToken=abc\n')).toBe(true);
    expect(npmrcHasAuth('//r.example/:_auth=abc\n')).toBe(true);
    expect(npmrcHasAuth('//r.example/:username=alice\n')).toBe(true);
    expect(npmrcHasAuth('always-auth=true\n')).toBe(true);
    expect(npmrcHasAuth('registry=https://r.example/\n')).toBe(false);
  });

  it('按包名优先取 scope 源，否则退回通用源', () => {
    const text = [
      'registry=https://general.example/npm/',
      '@demo:registry="https://scope.example/${TEAM}/"',
    ].join('\n');
    const env = { TEAM: 'team' };
    expect(npmrcRegistryOf(text, '@demo/pkg', env)).toBe('https://scope.example/team/');
    expect(npmrcRegistryOf(text, 'other', env)).toBe('https://general.example/npm/');
    expect(npmrcRegistryOf('', '@demo/pkg', env)).toBe('');
  });

  it('文本编辑认空格、引号、注释与多 scope，且值统一归一', () => {
    const text = '# note\n@a:registry = "https://old/"\n@b:registry=https://b.example/\nregistry=https://general.example/\n';
    expect(npmrcRegistryLineOf(text, '@a')).toBe('@a:registry = "https://old/"');
    expect(npmrcRegistryLineOf(text, '@c')).toBeUndefined();
    expect(setRegistry(text, '@a', 'https://new.example')).toBe(
      '# note\n@a:registry=https://new.example/\n@b:registry=https://b.example/\nregistry=https://general.example/\n',
    );
    expect(setRegistry(text, '@c', 'https://c.example')).toBe(`${text}@c:registry=https://c.example/\n`);
    expect(removeRegistry(text, '@a')).toBe('# note\n@b:registry=https://b.example/\nregistry=https://general.example/\n');
    expect(removeRegistry(text, '@c')).toBe(text);
  });

  it('userconfig 路径先看环境变量再退回主目录', () => {
    expect(npmrcUserConfigPath({ NPM_CONFIG_USERCONFIG: '/tmp/a', npm_config_userconfig: '/tmp/b' })).toBe('/tmp/a');
    expect(npmrcUserConfigPath({ npm_config_userconfig: '/tmp/b' })).toBe('/tmp/b');
    expect(npmrcUserConfigPath({})).toBe(join(homedir(), '.npmrc'));
  });
});
