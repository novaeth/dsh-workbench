import { describe, expect, it } from 'vitest';
import {
  HAND_ROLLED_BUTTONS,
  OWN_ICONS,
  handRolledButtonStylesOf,
  handRolledButtonsOf,
  handRolledIconsOf,
  registryCloseTimingOf,
  sharedHandRolledButtonsOf,
  stateDotImportsOf,
} from '../selfcheck/dsh-primitives-rules.mjs';

describe('名单', () => {
  it('手搓按钮类与自有图标名单还在', () => {
    expect(HAND_ROLLED_BUTTONS).toContain('wb-primaryButton');
    expect(HAND_ROLLED_BUTTONS).toContain('wb-switchKnob');
    expect(OWN_ICONS.has('IconBrandMark')).toBe(true);
    expect(OWN_ICONS.has('IconClose')).toBe(false);
  });
});

describe('handRolledButtonsOf', () => {
  it('手搓按钮类命中', () => {
    const sources = [{ where: 'Board.tsx', text: '<button className="wb-primaryButton" />' }];
    expect(handRolledButtonsOf(sources)).toEqual({
      passed: false,
      detail: 'Board.tsx → wb-primaryButton',
    });
  });

  it('不碰这些类就通过', () => {
    const sources = [{ where: 'Board.tsx', text: '<button className="wb-card" />' }];
    expect(handRolledButtonsOf(sources)).toEqual({ passed: true, detail: '' });
  });
});

describe('handRolledIconsOf', () => {
  it('从 shared 拿到名单外图标就命中', () => {
    const sources = [
      {
        where: 'Tip.tsx',
        text: "import { IconBrandMark, IconClose } from '@dsh-workbench/shared';\n",
      },
    ];
    expect(handRolledIconsOf(sources)).toEqual({
      passed: false,
      detail: 'Tip.tsx → IconClose',
    });
  });

  it('只拿 OWN_ICONS 就通过', () => {
    const sources = [{ where: 'Tip.tsx', text: "import { IconBrandMark } from '@dsh-workbench/shared';\n" }];
    expect(handRolledIconsOf(sources)).toEqual({ passed: true, detail: '' });
  });

  it('不是 shared 来的 Icon* 不管', () => {
    const sources = [{ where: 'Tip.tsx', text: "import { IconClose } from '@dsh-workbench/core/client';\n" }];
    expect(handRolledIconsOf(sources)).toEqual({ passed: true, detail: '' });
  });
});

describe('stateDotImportsOf', () => {
  it('import StateDot 就命中', () => {
    const sources = [{ where: 'Board.tsx', text: "import { StateDot } from '@dsh-workbench/shared';\n" }];
    expect(stateDotImportsOf(sources)).toEqual({ passed: false, detail: 'Board.tsx' });
  });

  it('不 import 就通过', () => {
    const sources = [{ where: 'Board.tsx', text: "import { Button } from '@dsh-workbench/shared';\n" }];
    expect(stateDotImportsOf(sources)).toEqual({ passed: true, detail: '' });
  });
});

describe('handRolledButtonStylesOf', () => {
  it('样式里还剩手搓类就失败', () => {
    expect(handRolledButtonStylesOf(new Set(['wb-card', 'wb-switch']))).toEqual({
      passed: false,
      detail: '还剩：wb-switch',
    });
  });

  it('样式里没有手搓类就通过', () => {
    expect(handRolledButtonStylesOf(new Set(['wb-card']))).toEqual({ passed: true, detail: '0 个' });
  });
});

describe('registryCloseTimingOf', () => {
  const base = {
    select: 'const setChoice = () => { registryOpen = true; };\n',
    inspect: 'const check = () => {\n  registryOpen = false;\n  setRawPhase(\'inspecting\');\n};\n',
  };

  it('选中不关、开始检查才关就通过', () => {
    const session = `${base.select}const setCustom = () => {};\n${base.inspect}const maybeAutoCheck = () => {};\n`;
    expect(registryCloseTimingOf(session)).toEqual({
      passed: true,
      detail: '选中不关 / 开始检查会关',
    });
  });

  it('选中就关就失败', () => {
    const session = `const setChoice = () => { closeRegistry(); };\nconst setCustom = () => {};\n${base.inspect}const maybeAutoCheck = () => {};\n`;
    expect(registryCloseTimingOf(session)).toEqual({
      passed: false,
      detail: '选中会关 / 开始检查会关',
    });
  });

  it('开始检查不关就失败', () => {
    const session = `${base.select}const setCustom = () => {};\nconst check = () => { go(); };\nconst maybeAutoCheck = () => {};\n`;
    expect(registryCloseTimingOf(session)).toEqual({
      passed: false,
      detail: '选中不关 / 开始检查没关',
    });
  });

  it('找不到片段时当作不关', () => {
    expect(registryCloseTimingOf('export const nothing = 1;')).toEqual({
      passed: false,
      detail: '选中不关 / 开始检查没关',
    });
  });
});

describe('sharedHandRolledButtonsOf', () => {
  it('命中就报处数与位置', () => {
    const sources = [{ where: 'Tip.tsx', text: 'const cls = "wb-outlineButton";' }];
    expect(sharedHandRolledButtonsOf(sources)).toEqual({
      passed: false,
      detail: '1 处：Tip.tsx → wb-outlineButton',
    });
  });

  it('没有命中就通过', () => {
    const sources = [{ where: 'Tip.tsx', text: 'const cls = "wb-card";' }];
    expect(sharedHandRolledButtonsOf(sources)).toEqual({ passed: true, detail: '0 处' });
  });
});
