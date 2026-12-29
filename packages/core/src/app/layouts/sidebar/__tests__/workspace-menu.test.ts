import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

describe('工作区行与切换器的样式', () => {
  it('★ hover 时箭头让位给三点：叠的就是行里那颗 WorkspaceRowAction', () => {
    const css = readFileSync(new URL('../workspace/ProjectSwitcher.module.css', import.meta.url), 'utf8');
    expect(css).toContain('.triggerAreaActive .triggerAction');
    expect(css).toContain('.rowAction {');
  });
});

describe('工作区菜单相关的词条', () => {
  it('★ 编辑与删除的旧词条已经删掉，删除失败与分组标题照旧', () => {
    expect('project.menu.edit' in dictionaries.zh).toBe(false);
    expect('project.menu.delete' in dictionaries.zh).toBe(false);
    expect(dictionaries.zh['project.delete.failed']).toBe('删除失败，请重试。');
    expect('project.archive.failed' in dictionaries.zh).toBe(false);
  });

  it('★ 默认工作区那组叫「其他」，默认工作区自己的名字不变', () => {
    expect(dictionaries.zh['project.group.other']).toBe('其他');
    expect(dictionaries.en['project.group.other']).toBe('Other');
    expect(dictionaries.zh['project.group.defaultWorkspace']).toBe('默认工作区');
    expect(dictionaries.en['project.group.defaultWorkspace']).toBe('Default workspace');
  });
});
