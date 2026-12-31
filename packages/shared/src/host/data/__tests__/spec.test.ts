import { describe, expect, it } from 'vitest';
import { isPackageName, splitNpmSpec } from '../spec.js';

describe('isPackageName：npm 包名语法唯一 owner', () => {
  it('★ 合法名字：小写、scope、~、214 字符都收', () => {
    for (const name of [
      'foo',
      'foo-bar',
      'foo_bar',
      'foo.bar',
      '@scope/foo',
      'foo~bar',
      '@scope/foo~bar',
      'a'.repeat(214),
    ]) {
      expect(isPackageName(name), name).toBe(true);
    }
  });

  it('★ 非法名字：大写、超长、空白、路径穿越、空 scope 都拒', () => {
    for (const name of [
      '',
      'Foo',
      '@Scope/foo',
      '@scope/Foo',
      'a'.repeat(215),
      'foo bar',
      '.',
      '..',
      '../x',
      '@scope/',
      '@scope/..',
      '@scope/.hidden',
      '@a/b/c',
      '~foo',
      '-foo',
    ]) {
      expect(isPackageName(name), name).toBe(false);
    }
  });
});

describe('splitNpmSpec：包名 + 版本 spec 拆分', () => {
  it('★ 接受裸名、带版本、scope 与 ~ 包名', () => {
    expect(splitNpmSpec('foo')).toEqual({ name: 'foo' });
    expect(splitNpmSpec('  foo  ')).toEqual({ name: 'foo' });
    expect(splitNpmSpec('foo@1.2.3')).toEqual({ name: 'foo', version: '1.2.3' });
    expect(splitNpmSpec('@scope/foo')).toEqual({ name: '@scope/foo' });
    expect(splitNpmSpec('@scope/foo@1.0.0')).toEqual({ name: '@scope/foo', version: '1.0.0' });
    expect(splitNpmSpec('foo~bar')).toEqual({ name: 'foo~bar' });
    expect(splitNpmSpec('foo@latest')).toEqual({ name: 'foo', version: 'latest' });
  });

  it('★ 包名或版本不合法就整条拒', () => {
    expect(splitNpmSpec('')).toBeUndefined();
    expect(splitNpmSpec('Foo')).toBeUndefined();
    expect(splitNpmSpec('@scope/')).toBeUndefined();
    expect(splitNpmSpec(`${'a'.repeat(215)}`)).toBeUndefined();
    expect(splitNpmSpec('foo@!bad')).toBeUndefined();
    expect(splitNpmSpec('bad name@1.0.0')).toBeUndefined();
  });
});
