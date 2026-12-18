import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

describe('用不了的模块：行还在，行尾一个红色警告图标', () => {
  it('★ 图标用 dsh 的三角警告（不手搓），颜色走错误色令牌', () => {
    const source = read('shell/UnusableMark.tsx');
    const css = read('shell/UnusableMark.module.css');

    expect(source).toContain('IconWarningTriangleOutlineRegular');
    expect(css).toContain('--dsw-alias-state-error-primary');
    expect(css).toContain('width: var(--wb-len-20)');
  });

  it('★ 点它去模块市场（原因在那里，这里不解释）', () => {
    const source = read('shell/UnusableMark.tsx');

    expect(source).toContain('onOpenMarket');
    expect(source).toContain("t('panels.unusable')");
  });

  it('★ 两处行都按 usable === false 挂它（模块行与后台行）', () => {
    expect(read('shell/ModulesPage.tsx')).toContain('row.usable === false ? <UnusableMark');
    expect(read('shell/PanelGroupRows.tsx')).toContain('row.usable === false ? <UnusableMark');
  });

  it('★ 图标只有无障碍名字，不写原因文案（中文 + 英文都在）', () => {
    expect((dictionaries.zh as Record<string, string>)['panels.unusable']).toBeTruthy();
    expect((dictionaries.en as Record<string, string>)['panels.unusable']).toBeTruthy();
  });
});
