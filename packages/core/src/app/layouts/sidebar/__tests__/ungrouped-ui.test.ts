import { describe, expect, it } from 'vitest';
import { en, zh } from '@dsh-workbench/shared';

describe('未分组相关的词条', () => {
  it('★ 刷新加载与未分组标签中英文都在', () => {
    expect(zh['project.loading']).toBe('正在加载工作区列表…');
    expect(en['project.loading']).toBe('Loading workspace list…');
    expect(zh['session.group.ungrouped']).toBe('未分组');
    expect(en['session.group.ungrouped']).toBe('Ungrouped');
  });
});
