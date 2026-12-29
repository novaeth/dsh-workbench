import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REGISTRY_CHOICE,
  customRegistryAllowed,
  initialChoiceOf,
  parseRegistryChoice,
  reconcileRegistryChoice,
  registryChoiceFrom,
  registryOfChoice,
  sameChoiceOf,
  sameRegistryUrl,
} from '../registry/registry-choice';
import { registryOptions } from '../registry/registry-options';

describe('registry choice 规则', () => {
  const options = registryOptions({
    registry: 'https://registry.npmmirror.com/',
    fallbackRegistries: ['https://npm.corp.example/'],
    resolved: 'https://registry.npmjs.org/',
  });

  it('URL 合法性 / 归一 / 等价都按同一条地址规则', () => {
    expect(customRegistryAllowed('https://npm.corp.example/')).toBe(true);
    expect(customRegistryAllowed('npm.corp.example')).toBe(false);
    expect(customRegistryAllowed('ftp://npm.corp.example/')).toBe(false);
    expect(customRegistryAllowed('https://u:p@npm.corp.example/')).toBe(false);
    expect(sameRegistryUrl('https://R.EXAMPLE.com', 'https://r.example.com/')).toBe(true);
    expect(sameRegistryUrl('https://a.example.com/', 'https://b.example.com/')).toBe(false);
    expect(sameRegistryUrl('r.example', 'r.example')).toBe(false);
  });

  it('choice 解析接受规范地址、拒绝非法地址；choice → registry 归一', () => {
    expect(parseRegistryChoice('{"kind":"url","value":"https://r.example"}')).toEqual({
      kind: 'url',
      value: 'https://r.example/',
    });
    expect(parseRegistryChoice('{"kind":"url","value":"r.example"}')).toEqual(DEFAULT_REGISTRY_CHOICE);
    expect(parseRegistryChoice('{"kind":"url","value":"https://u:p@r.example/"}')).toEqual(
      DEFAULT_REGISTRY_CHOICE,
    );
    expect(registryOfChoice({ kind: 'custom', value: 'x' }, 'https://R.example:443')).toBe(
      'https://r.example/',
    );
    expect(registryOfChoice({ kind: 'custom', value: 'x' }, 'r.example')).toBeUndefined();
    expect(registryOfChoice({ kind: 'url', value: 'https://r.example/' }, '')).toBe('https://r.example/');
    expect(registryOfChoice(DEFAULT_REGISTRY_CHOICE, 'https://r.example/')).toBeUndefined();
  });

  it('初始 choice：匹配选项 / 匹配 resolved → 默认 / 其余自定义', () => {
    expect(initialChoiceOf('https://registry.npmmirror.com', options, null).choice.kind).toBe('url');
    expect(initialChoiceOf('https://registry.npmjs.org', options, 'https://registry.npmjs.org/').choice).toEqual(
      DEFAULT_REGISTRY_CHOICE,
    );
    expect(initialChoiceOf('https://mine.example', options, null)).toEqual({
      choice: { kind: 'custom', value: '' },
      custom: 'https://mine.example',
    });
    expect(initialChoiceOf(undefined, options, null)).toEqual({
      choice: DEFAULT_REGISTRY_CHOICE,
      custom: '',
    });
  });

  it('对账按 URL 归一相等，带 / 不带尾斜杠都算还在列表里', () => {
    const choice = { kind: 'url', value: 'https://registry.npmmirror.com' } as const;
    expect(reconcileRegistryChoice(choice, options)).toEqual(choice);
    expect(reconcileRegistryChoice({ kind: 'url', value: 'https://gone.example' }, options)).toEqual(
      DEFAULT_REGISTRY_CHOICE,
    );
    expect(sameChoiceOf(choice, { kind: 'url', value: 'https://registry.npmmirror.com/' })).toBe(true);
    expect(sameChoiceOf(choice, { kind: 'default', value: '' })).toBe(false);
  });

  it('preset 的 registry 非空时作自定义 choice', () => {
    expect(registryChoiceFrom('  ')).toBeUndefined();
    expect(registryChoiceFrom(' https://r.example ')).toEqual({ kind: 'custom', value: 'https://r.example' });
  });
});
