import { describe, expect, it } from 'vitest';
import { STORAGE_KEY_PANEL_PINS } from '@dsh-workbench/shared';
import { canUnpinPanel, isPanelShown, unpinnedFromText, withPanelPinned } from '../panel/panel-pins';
import { createPanelPinsStore } from '../panel/panel-pins-store';

function memory(): { read: (key: string) => string | null; write: (key: string, value: string | null) => void } {
  const data = new Map<string, string>();
  return {
    read: (key) => data.get(key) ?? null,
    write: (key, value) => {
      if (value === null) data.delete(key);
      else data.set(key, value);
    },
  };
}

describe('面板列固定/收起：跟 dsh 官方 sidebar 的 unpinned 语义一致', () => {
  it('★ 未收起的都显示；收起的从面板列里拿掉', () => {
    expect(isPanelShown('schedules', [])).toBe(true);
    expect(isPanelShown('schedules', ['schedules'])).toBe(false);
  });

  it('★ 「更多」菜单不在了就把收起的入口放回来（否则用户再也点不回来）', () => {
    expect(isPanelShown('schedules', ['schedules'], true)).toBe(false);
    expect(isPanelShown('schedules', ['schedules'], false)).toBe(true);
  });

  it('★ 只有「更多」菜单在场才给取消固定（菜单没了，收起就回不来）', () => {
    expect(canUnpinPanel('market', true)).toBe(true);
    expect(canUnpinPanel('market', false)).toBe(false);
    expect(canUnpinPanel('plugins', true)).toBe(false);
  });

  it('★ 插件入口永远显示（官方写死 id === "plugins" 不进更多菜单）', () => {
    expect(isPanelShown('plugins', ['plugins'])).toBe(true);
    expect(withPanelPinned([], 'plugins', false)).toEqual([]);
    expect(withPanelPinned(['plugins'], 'plugins', true)).toEqual(['plugins']);
  });

  it('★ 收起 = 进 unpinned；固定 = 从 unpinned 里删掉', () => {
    expect(withPanelPinned([], 'schedules', false)).toEqual(['schedules']);
    expect(withPanelPinned(['schedules', 'market'], 'schedules', true)).toEqual(['market']);
  });

  it('★ 已经是要的状态就不换引用（setState 靠这个跳过重渲染）', () => {
    const unpinned = ['schedules'];

    expect(withPanelPinned(unpinned, 'schedules', false)).toBe(unpinned);
    expect(withPanelPinned(unpinned, 'market', true)).toBe(unpinned);
  });
});

describe('面板固定名单落 localStorage：刷新页面还在', () => {
  it('★ 坏值 / 非数组 / 非字符串都当没存过（不抛、不认垃圾）', () => {
    expect(unpinnedFromText(null)).toEqual([]);
    expect(unpinnedFromText('not json')).toEqual([]);
    expect(unpinnedFromText('{"market":true}')).toEqual([]);
    expect(unpinnedFromText('["market",1,"","schedules"]')).toEqual(['market', 'schedules']);
  });

  it('★ 取消固定写进存储，下一次建店（刷新）读回来', () => {
    const persistence = memory();
    createPanelPinsStore(persistence).setPinned('market', false);
    expect(persistence.read(STORAGE_KEY_PANEL_PINS)).toBe('["market"]');
    expect(createPanelPinsStore(persistence).getSnapshot()).toEqual(['market']);
  });

  it('★ 没变化不写也不通知；有变化只写一次、只通知一次', () => {
    let writes = 0;
    let notified = 0;
    const store = createPanelPinsStore({ read: () => null, write: () => { writes += 1; } });
    store.subscribe(() => { notified += 1; });

    store.setPinned('market', true);
    store.setPinned('plugins', false);
    expect(writes).toBe(0);
    expect(notified).toBe(0);

    store.setPinned('market', false);
    expect(writes).toBe(1);
    expect(notified).toBe(1);
    expect(store.getSnapshot()).toEqual(['market']);
  });
});
