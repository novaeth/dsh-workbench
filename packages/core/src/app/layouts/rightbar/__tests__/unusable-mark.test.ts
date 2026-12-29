import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('用不了的模块：行尾一个红色警告图标', () => {
  it('★ 颜色走错误色令牌', () => {
    const css = read('shell/UnusableMark.module.css');

    expect(css).toContain('--dsw-alias-state-error-primary');
    expect(css).toContain('width: var(--wb-len-20)');
  });

  it('★ 图标只有无障碍名字，不写原因文案（中文 + 英文都在）', () => {
    expect((dictionaries.zh as Record<string, string>)['panels.unusable']).toBeTruthy();
    expect((dictionaries.en as Record<string, string>)['panels.unusable']).toBeTruthy();
  });
});
