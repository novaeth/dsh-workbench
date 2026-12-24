import { describe, expect, it } from 'vitest';
import { RIGHTBAR_FULLSCREEN_WIDTH } from '@dsh-workbench/shared';
import { rightbarPresentation, rightbarShown } from '../shell/presentation';

describe('rightbarPresentation', () => {
  it('宽屏且放得下：占一条轨道，不全屏', () => {
    expect(rightbarPresentation({ shown: true, viewportWidth: 1440, canShow: true })).toEqual({
      track: true,
      fullscreen: false,
      collapse: false,
    });
  });

  it('窄屏一律全屏覆盖（跟出场同一档：viewportWidth < 768）', () => {
    expect(
      rightbarPresentation({
        shown: true,
        viewportWidth: RIGHTBAR_FULLSCREEN_WIDTH - 1,
        canShow: true,
      }),
    ).toEqual({ track: false, fullscreen: true, collapse: false });
  });

  it('全屏那档不再占轨道（窄屏不能在对话区旁边再挤一条）', () => {
    expect(rightbarPresentation({ shown: true, viewportWidth: 390, canShow: true }).track).toBe(false);
  });

  it('宽屏放不下：按官方逻辑自动收起，不占轨也不全屏', () => {
    expect(rightbarPresentation({ shown: true, viewportWidth: 1440, canShow: false })).toEqual({
      track: true,
      fullscreen: false,
      collapse: true,
    });
  });

  it('窄屏放不下仍由全屏接管，不触发自动收起', () => {
    expect(
      rightbarPresentation({
        shown: true,
        viewportWidth: RIGHTBAR_FULLSCREEN_WIDTH - 1,
        canShow: false,
      }),
    ).toEqual({
      track: false,
      fullscreen: true,
      collapse: false,
    });
  });

  it('收起时不占轨道也不全屏', () => {
    expect(rightbarPresentation({ shown: false, viewportWidth: 390, canShow: false })).toEqual({
      track: false,
      fullscreen: false,
      collapse: false,
    });
  });
});

describe('rightbarShown', () => {
  it('主面板页（插件、模块市场）打开时暂不展示，回到对话按原展开状态恢复', () => {
    expect(rightbarShown(true, true)).toBe(false);
    expect(rightbarShown(true, false)).toBe(true);
    expect(rightbarShown(false, false)).toBe(false);
  });
});
