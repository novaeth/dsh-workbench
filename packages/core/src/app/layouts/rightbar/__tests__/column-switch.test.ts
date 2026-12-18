import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { zh } from '@dsh-workbench/shared';

const VIEW = readFileSync(new URL('../board/ColumnSwitch.tsx', import.meta.url), 'utf8');

describe('切换右侧栏的两颗钮：用看板 / 侧边栏，不用「面板」', () => {
  it('★ 工作台钮按开合给「打开 / 收起工作台看板」', () => {
    expect(VIEW).toContain("t('rightbar.column.workbenchExpand')");
    expect(VIEW).toContain("t('rightbar.column.workbenchCollapse')");
    expect(VIEW).not.toContain("rightbar.column.workbenchExpandAria");
  });

  it('★ dsh 钮按开合给「打开侧边栏 / 收起侧边栏」，可访问名带「右侧」', () => {
    expect(VIEW).toContain("t('rightbar.column.dshExpand')");
    expect(VIEW).toContain("t('rightbar.column.dshCollapse')");
    expect(VIEW).toContain("t('rightbar.column.dshExpandAria')");
    expect(VIEW).toContain("t('rightbar.column.dshCollapseAria')");
    expect(VIEW).not.toContain("t('rightbar.column.dsh')");
  });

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
