import { describe, expect, it } from 'vitest';
import { zh } from '@dsh-workbench/shared';

describe('切换右侧栏的钮：用看板 / 侧边栏的说法', () => {
  it('★ 中文就是官方的说法：看板 / 侧边栏，不再写「数据面板」', () => {
    expect(zh['rightbar.label']).toBe('工作台看板');
    expect(zh['rightbar.collapse']).toBe('收起工作台看板');
    expect(zh['rightbar.column.workbenchExpand']).toBe('打开工作台看板');
    expect(zh['rightbar.column.workbenchCollapse']).toBe('收起工作台看板');
    expect(zh['rightbar.column.dshExpand']).toBe('打开侧边栏');
    expect(zh['rightbar.column.dshCollapse']).toBe('收起侧边栏');
    expect(zh['rightbar.column.dshExpandAria']).toBe('打开右侧边栏');
    expect(zh['rightbar.column.dshCollapseAria']).toBe('收起右侧边栏');
    expect(zh['board.title']).toBe('工作台看板');
  });
});
