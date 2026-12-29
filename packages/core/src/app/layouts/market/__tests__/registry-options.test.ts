import { describe, expect, it } from 'vitest';
import { zh } from '@dsh-workbench/shared';
import type { Translate } from '@dsh-workbench/shared';
import {
  customRegistryAllowed,
  optionLabel,
  registryChoiceFrom,
  registryName,
  registryOf,
  registryOptions,
} from '../registry/registry-options';

const t = ((key: string, params?: Readonly<Record<string, string>>) => {
  let text = (zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace(`{${name}}`, value);
  return text;
}) as unknown as Translate;

describe('添加模块浮层：来源选项（按 dsh 插件页的骨架）', () => {
  it('来源列表：宿主配的源在前、它的回退源跟上、「用默认」排最后、自定义地址最后（与 dsh 同序）', () => {
    const options = registryOptions({
      registry: 'https://registry.npmmirror.com/',
      fallbackRegistries: [],
      resolved: null,
    });
    expect(options.map((option) => option.choice.kind)).toEqual(['url', 'default', 'custom']);
  });

  it('★ 认识的源带上名字与主机（照 dsh 的「{name}（{host}）」），不认识的原样显示主机', () => {
    const options = registryOptions({
      registry: 'https://registry.npmmirror.com/',
      fallbackRegistries: [
        'https://registry.npmjs.org/',
        'https://npm.corp.example/',
        'https://registry.npmmirror.com/',
      ],
      resolved: null,
    });
    expect(options.map((option) => optionLabel(option, t))).toEqual([
      '中国大陆镜像源（registry.npmmirror.com）',
      'npm 官方源（registry.npmjs.org）',
      'npm.corp.example',
      '默认安装源（registry.npmjs.org）',
      '自定义地址',
    ]);
  });

  it('★ 「默认」按宿主解析到的源显示名字，且与它去重成一项（真机那组的形状）', () => {
    const options = registryOptions({
      registry: null,
      fallbackRegistries: ['https://registry.npmmirror.com/'],
      resolved: 'https://registry.npmmirror.com/',
    });
    expect(options.map((option) => option.choice.kind)).toEqual(['default', 'custom']);
    expect(registryName(options[0]!, t)).toBe('中国大陆镜像源');
    expect(optionLabel(options[0]!, t)).toBe('中国大陆镜像源（registry.npmmirror.com）');
  });

  it('★ 两边都不知道时才是「默认安装源」，主机落 npm 官方源（dsh 的 registryText 那一支）', () => {
    const options = registryOptions({ registry: null, fallbackRegistries: [], resolved: null });
    expect(options.map((option) => option.choice.kind)).toEqual(['default', 'custom']);
    expect(registryName(options[0]!, t)).toBe('默认安装源');
    expect(optionLabel(options[0]!, t)).toBe('默认安装源（registry.npmjs.org）');
  });

  it('自定义地址：必须 http(s)，否则不给宿主（免得把垃圾串当源发出去）', () => {
    expect(customRegistryAllowed('https://npm.corp.example/')).toBe(true);
    expect(customRegistryAllowed('http://npm.corp.example/')).toBe(true);
    expect(customRegistryAllowed('npm.corp.example')).toBe(false);
    expect(registryOf({ kind: 'custom', value: '' }, 'https://npm.corp.example/')).toBe(
      'https://npm.corp.example/',
    );
    expect(registryOf({ kind: 'custom', value: '' }, 'npm.corp.example')).toBeUndefined();
    expect(registryOf({ kind: 'default', value: '' }, '')).toBeUndefined();
    expect(registryOf({ kind: 'url', value: 'https://r.example/' }, '')).toBe('https://r.example/');
  });

});

describe('发现页把规格交过来时，源怎么落', () => {
  it('★ 带了源 → 落成自定义那一档（原样保留，不改写）', () => {
    expect(registryChoiceFrom('https://npm.corp.example/team/')).toEqual({
      kind: 'custom',
      value: 'https://npm.corp.example/team/',
    });
  });

  it('没有源 / 空串 → 交给原本记住的那一档', () => {
    expect(registryChoiceFrom(undefined)).toBeUndefined();
    expect(registryChoiceFrom('')).toBeUndefined();
    expect(registryChoiceFrom('   ')).toBeUndefined();
  });
});
