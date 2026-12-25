import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIDEBAR_CHILD_SLOTS } from '@dsh-workbench/shared';

const read = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const SECTION = read('workspace/WorkspaceSection.tsx');
const SIDEBAR = read('Sidebar.tsx');
const PICK = read('session/session-pick.ts');

describe('dsh 0.4 的 workspace 标题动作槽', () => {
  it('契约形状与上游的 list/root 一致', () => {
    expect(SIDEBAR_CHILD_SLOTS['sidebar.workspaces.header.action']).toEqual({ kind: 'list', scope: 'root' });
  });

  it('★ 宽栏标题区渲染它，并把 busy 与 addWorkspace 原样递给插槽', () => {
    expect(SECTION).toContain("renderSlot('sidebar.workspaces.header.action', { busy, addWorkspace })");
    expect(SIDEBAR).toContain('busy={busy}');
    expect(SIDEBAR).toContain('addWorkspace={adoptWorkspace}');
  });

  it('★ 工作区选择器与操作同一行；展开会话搜索时收起选择器与新会话', () => {
    expect(SECTION).toContain('{switcher}');
    expect(SECTION).toContain('search.open && styles.switcherHidden');
    expect(SECTION).toContain('search.open && styles.actionsOpen');
    expect(SECTION).not.toContain("t('workspace.section')");
  });

  it('★ 添加入口走新会话语义（复用空白），不是打开历史首条', () => {
    expect(SIDEBAR).toContain('onAdopted: openAdopted');
    expect(SIDEBAR).toContain('openAddedProject(');
    expect(PICK).toContain('export function openAddedProject');
  });
});
