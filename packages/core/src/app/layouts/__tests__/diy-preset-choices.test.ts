import { describe, expect, it } from 'vitest';
import { zh } from '@dsh-workbench/shared';
import type { WorkbenchDiyPresetSource } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { diyPresetChoicesOf, diyPresetLabelOf } from '../workbench-settings/options/diy-preset-choices';

const t = (key: string, params?: Record<string, unknown>): string => {
  let text = (zh as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace(`{${name}}`, String(value));
  return text;
};

const COPY: Readonly<Record<string, string>> = {
  presetStandardName: '传统模式',
  presetChatName: '聊天模式',
  presetAgentName: '智能体模式',
  presetMinimalName: '极简模式',
};

const official = (key: string): string => COPY[key] ?? key;

const source = (overrides: Partial<WorkbenchDiyPresetSource> = {}): WorkbenchDiyPresetSource => ({
  id: 'standard',
  name: null,
  description: null,
  usable: true,
  ...overrides,
});

describe('DIY 来源下拉的选项', () => {
  it('★ 出厂模式的名字取 dsh 自己的语言包；查不到就退回原 id', () => {
    expect(diyPresetLabelOf(source(), official)).toBe('传统模式');
    expect(diyPresetLabelOf(source({ id: 'chat' }), official)).toBe('聊天模式');
    expect(diyPresetLabelOf(source({ id: 'ptc' }), official)).toBe('智能体模式');
    expect(diyPresetLabelOf(source({ id: 'minimal' }), official)).toBe('极简模式');
    expect(diyPresetLabelOf(source({ id: 'cordis' }), official)).toBe('cordis');
    expect(diyPresetLabelOf(source({ id: 'mine' }), official)).toBe('mine');
    expect(diyPresetLabelOf(source({ id: 'chat' }))).toBe('chat');
    expect(diyPresetLabelOf(source({ id: 'chat' }), t)).toBe('chat');
  });

  it('★ 自己命名的模式照原名显示（不被出厂词表盖掉）', () => {
    expect(diyPresetLabelOf(source({ id: 'standard', name: '公司标准' }), official)).toBe('公司标准');
  });

  it('不可用的来源标出来并禁选；可用的能选', () => {
    const choices = diyPresetChoicesOf({
      t,
      official,
      sources: [source(), source({ id: 'broken', name: '坏的', usable: false })],
      stored: 'standard',
    });
    expect(choices.selected).toBe('standard');
    expect(choices.unavailable).toBe(false);
    expect(choices.options.map((option) => [option.value, option.label, option.disabled])).toEqual([
      ['standard', '传统模式', undefined],
      ['broken', '坏的（不可用）', true],
    ]);
  });

  it('★ 存着的来源不在名单里：补一条禁选的「不可用」，别把值悄悄换掉', () => {
    const choices = diyPresetChoicesOf({ t, official, sources: [source()], stored: 'ptc' });
    expect(choices.selected).toBe('ptc');
    expect(choices.unavailable).toBe(true);
    expect(choices.options.at(-1)).toEqual({
      value: 'ptc',
      label: '智能体模式（不可用）',
      disabled: true,
      searchText: 'ptc',
    });
  });

  it('已移除的旧创造模式不再套旧名字：只剩原 id', () => {
    const choices = diyPresetChoicesOf({ t, official, sources: [source()], stored: 'cordis' });
    expect(choices.options.at(-1)?.label).toBe('cordis（不可用）');
  });

  it('★ 存着的来源不在名单里、也没有官方名字：用原 id', () => {
    const choices = diyPresetChoicesOf({ t, sources: [source()], stored: 'deleted-mode' });
    expect(choices.options.at(-1)?.label).toBe('deleted-mode（不可用）');
  });

  it('★ 存着的来源还在但坏了：同样算不可用', () => {
    const choices = diyPresetChoicesOf({
      t,
      official,
      sources: [source({ id: 'mine', name: '我的模式', usable: false })],
      stored: 'mine',
    });
    expect(choices.unavailable).toBe(true);
  });
});
