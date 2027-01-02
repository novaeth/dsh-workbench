import { translateStubOf } from '@dsh-workbench/shared/testing';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';
import { BoardEmpty } from '../board/BoardEmpty';
import type { BoardEmptyVariant } from '../board/board-state';

const t = translateStubOf({});
const noop = (): void => undefined;

function render(variant: BoardEmptyVariant): string {
  return renderToStaticMarkup(
    h(BoardEmpty, { t, variant, onBuildModule: noop, onOpenModules: noop, onOpenMarket: noop }),
  );
}

describe('看板空态', () => {
  it('一个模块都没装：说「还没有安装模块」', () => {
    const html = render('none-installed');

    expect(html).toContain('panels.empty');
    expect(html).not.toContain('panels.emptyOnBoard');
    expect(html).not.toContain('panels.emptyBackground');
  });

  it('★ 装了但一张都没画出来：说「看板上还没有模块」，把下一步指向「选择模块」', () => {
    const html = render('off-board');

    expect(html).toContain('panels.emptyOnBoard');
    expect(html).not.toContain('panels.emptyHint');
  });

  it('★ 只有后台模块：改说「没有可显示的模块」，不去让用户挑看板模块', () => {
    const html = render('background-only');

    expect(html).toContain('panels.emptyBackground');
    expect(html).toContain('panels.emptyBackgroundHint');
    expect(html).not.toContain('panels.emptyOnBoard');
  });

  it('★ 当前会话没有工作区目录：说没有工作区目录，不给建模块/选模块/逛市场的动作', () => {
    const html = render('no-project');

    expect(html).toContain('rightbar.noProject');
    expect(html).toContain('rightbar.noProjectHint');
    expect(html).not.toContain('panels.buildModule');
    expect(html).not.toContain('panels.choose');
    expect(html).not.toContain('panels.browseMarket');
  });

  it('★ 看板这里不提「坏了」：三块屏都不带原因与模块名（原因只在模块市场）', () => {
    for (const variant of ['none-installed', 'off-board', 'background-only'] as const) {
      const html = render(variant);

      expect(html).not.toContain('没有显示');
      expect(html).not.toContain('缺少依赖');
      expect(html).not.toContain('需要更新');
    }
  });

  it('★ 三句空态文案都在词典里、两语都齐（漏了会把键原样上屏）', () => {
    const keys = [
      'panels.empty',
      'panels.emptyHint',
      'panels.emptyOnBoard',
      'panels.emptyOnBoardHint',
      'panels.emptyBackground',
      'panels.emptyBackgroundHint',
      'rightbar.noProject',
      'rightbar.noProjectHint',
    ];
    for (const key of keys) {
      expect((dictionaries.zh as Record<string, string>)[key], key).toBeTruthy();
      expect((dictionaries.en as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
