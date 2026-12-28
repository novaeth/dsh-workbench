import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const ROW_ACTION = read('workspace/WorkspaceRowAction.tsx');
const ROW_LABEL = read('workspace/WorkspaceRowLabel.tsx');
const SIDEBAR = read('Sidebar.tsx');
const INJECT = read('sidebar-inject.ts');
const CLIENT = read('../../client.tsx');
const MENU = read('workspace-menu/workspace-menu.ts');

describe('工作区行的三点菜单：悬停换图标、点开走官方 contextMenus', () => {
  it('★ 三点那颗挨着行尾开（align=end），开在那一刻量到的按钮右下角', () => {
    expect(ROW_ACTION).toContain('IconEllipsisOutlineRegular');
    expect(ROW_ACTION).toContain('aria-haspopup="menu"');
    expect(ROW_ACTION).toContain('const rect = event.currentTarget.getBoundingClientRect()');
    expect(ROW_ACTION).toContain("onMenu({ point: { x: rect.right, y: rect.bottom }, align: 'end', mode: 'toggle' })");
    expect(ROW_ACTION).toContain('data-workspace-menu-trigger=""');
    expect(ROW_ACTION).toContain('data-context-menu-trigger=""');
    expect(ROW_ACTION).toContain('aria-expanded={menuOpen}');
    expect(ROW_ACTION).toContain("t('project.menu.row'");
  });

  it('★ 菜单由官方 workspace target 打开：kind / workspaceId / path / displayTitle 都带上', () => {
    expect(INJECT).toContain('createWorkspaceMenu({');
    expect(INJECT).toContain('workspaceOf:');
    expect(INJECT).toContain('canDelete:');
    expect(MENU).toContain('live.open(');
    expect(MENU).toContain("kind: 'workspace'");
    expect(MENU).toContain('workspaceId: workspace.workspaceId as WorkspaceId');
    expect(MENU).toContain('path: workspace.path');
    expect(MENU).toContain("const { dir, name } = displayNameOf(workspace)");
    expect(MENU).toContain("displayTitle: name === '' ? dir : name");
    expect(MENU).toContain('openMenu.point');
  });

  it('★ 再点同一个工作区的三点是关（mode=toggle），右键和首次打开不关（mode=open）', () => {
    expect(MENU).toContain("openMenu.mode === 'toggle' && active?.kind === 'workspace' && active.value.workspaceId === workspace.workspaceId");
    expect(MENU).toContain('live.close();');
    expect(MENU).toContain('menus.resolve(target)');
    expect(ROW_LABEL).toContain("mode: 'open'");
  });

  it('★ 工作区菜单 target 和 active 通过官方 contextMenus 服务走，自绘菜单已删', () => {
    expect(CLIENT).toContain('shortcutSeat(ctx)');
    expect(CLIENT).toContain('...workspaceMenu,');
    expect(CLIENT).toContain('hooks: { ...sessionMenu.hooks, ...workspaceMenu.hooks, ...shortcuts.hooks }');
    expect(INJECT).toContain('hooks: { workspaceMenu: menu.state }');
    expect(INJECT).toContain('sessionMenuOpener: menus()?.opener ?? NO_MENU_OPENER');
    expect(INJECT).not.toContain('openSessionMenu');
    expect(INJECT).toContain('sessionMenuOpener: menus()?.opener ?? NO_MENU_OPENER');
    expect(SIDEBAR).toContain('openWorkspaceMenu={props.openWorkspaceMenu}');
    expect(SIDEBAR).toContain('useWorkspaceMenu={props.useWorkspaceMenu}');
    expect(MENU).toContain('menus.resolve(target)');
    expect(MENU).not.toContain('<Menu');
    expect(MENU).not.toContain('@deepseek-ai/dsh-client-ui-primitives');
    expect(INJECT).not.toContain('selectWorkspaceMenu');
    expect(SIDEBAR).not.toContain('editWorkspace');
    expect(SIDEBAR).not.toContain('archiveAllSessions');
    expect(SIDEBAR).not.toContain('workspaceAccess');
    expect(SIDEBAR).not.toContain('allArchivedIds');
    expect('project.menu.edit' in dictionaries.zh).toBe(false);
    expect('project.menu.delete' in dictionaries.zh).toBe(false);
    expect(dictionaries.zh['project.delete.failed']).toBe('删除失败，请重试。');
    expect('project.archive.failed' in dictionaries.zh).toBe(false);
  });

  it('★ 官方删除动作在自定义左栏下没人落对话框：只截「删除工作区」这一项，其余项仍走官方', () => {
    expect(MENU).toContain("doc.addEventListener('click', onClick, true)");
    expect(MENU).toContain("doc.removeEventListener('click', onClick, true)");
    expect(MENU).toContain('button[role="menuitem"]');
    expect(MENU).toContain('[role="menu"][data-context-menu]');
    expect(MENU).toContain('matchesWorkspaceDeleteRow(rows, row, snapshot.deleteTarget)');
    expect(MENU).toContain('deleteTargetOf');
    expect(MENU).toContain("action.id.startsWith('workspace.delete/')");
    expect(MENU).toContain('afterContent !== true');
    expect(MENU).toContain('matchesWorkspaceDeleteRow');
    expect(INJECT).not.toContain("ctx.locale.bind('workspace')('delete.workspace')");
    expect(INJECT).not.toContain('deleteWorkspaceLabel');
    expect(INJECT).toContain("access.source('workspace', workspace.workspaceId as WorkspaceId, 'workspace/delete').getSnapshot()");
    expect(SIDEBAR).toContain('deleteWorkspace={props.deleteWorkspace}');
    expect(SIDEBAR).toContain('dismissWorkspaceDelete={props.dismissWorkspaceDelete}');
    expect(SIDEBAR).not.toContain('closeWorkspaceMenu');
    expect(SIDEBAR).not.toContain('selectWorkspaceMenu');
  });

  it('★ 选删除只是开确认框：真正删要等对话框确认那一下', () => {
    expect(MENU).not.toContain('deleteWorkspace');
    expect(MENU).toContain('deleteRequest: workspace');
  });
});

describe('选择工作区那颗开关：hover 换成三点、点它开菜单、右键也开', () => {
  it('★ hover 时箭头让位给三点：叠的就是行里那颗 WorkspaceRowAction', () => {
    const css = read('workspace/ProjectSwitcher.module.css');
    expect(css).toContain('.triggerAreaActive .triggerAction');
    expect(css).toContain('.rowAction {');
  });
});

describe('工作区列表的排序与定位', () => {
  it('★ 排序键：档位 → 最近活动 → 宿主顺序；最近活动在侧栏算好传下来', () => {
    expect(SIDEBAR).toContain('workspaceSortRecencyOf({ items, sessions, archivedIds: archivedSet })');
    expect(SIDEBAR).toContain('recency={recency}');
  });

  it('★ 打开时滚到该去的那行：待审批/有结果取最高优先级（同档取先出现的），只有在跑或无状态就回退当前工作区，没当前就传 null', () => {
    expect(ROW_LABEL).toContain("row.scrollIntoView({ block: 'nearest', inline: 'nearest' })");
    expect(ROW_LABEL).toContain('if (revealRef.current)');
  });
});

describe('右键工作区那一项：跟 dsh 官方同一套（指针位置开菜单，键盘也认）', () => {
  it('★ 右键在指针处开菜单，不是浏览器菜单；开在指针右下（align=start）', () => {
    expect(ROW_LABEL).toContain("row.addEventListener('contextmenu', context)");
    expect(ROW_LABEL).toContain('event.preventDefault()');
    expect(ROW_LABEL).toContain('event.stopPropagation()');
    expect(ROW_LABEL).toContain("menuRef.current?.({ point, align: 'start', mode: 'open' })");
  });

  it('★ 键盘那次：ContextMenu 键与 Shift+F10（跟官方同一个判据），开在行的左下', () => {
    expect(ROW_LABEL).toContain("event.key !== 'ContextMenu'");
    expect(ROW_LABEL).toContain("event.key === 'F10' && event.shiftKey");
    expect(ROW_LABEL).toContain("show(event, { x: rect.left, y: rect.bottom })");
  });

  it('★ 右键落点：指针在哪就开在哪（键盘触发时客户端坐标是 0，才退回行的 rect）', () => {
    expect(ROW_LABEL).toContain('const keyboard = event.clientX === 0 && event.clientY === 0');
    expect(ROW_LABEL).toContain('x: rect?.left ?? event.clientX, y: rect?.bottom ?? event.clientY');
    expect(ROW_LABEL).toContain('row.focus({ preventScroll: true })');
  });
});

describe('新会话收敛到官方 startSession', () => {
  it('★ 侧栏的新会话按钮直接调 startSession(当前工作区)；没有当前工作区就交给官方回落', () => {
    expect(SIDEBAR).toContain('props.startSession(current?.workspaceId)');
    expect(SIDEBAR).not.toContain('openNewSession');
    expect(CLIENT).toContain('if (workspaceId === undefined) ctx.uiWorkspace.startSession(undefined);');
    expect(CLIENT).toContain('ctx.uiWorkspace.startSession(undefined)');
  });
});

describe('快捷键提示与无障碍：读官方命令目录，不写死键位', () => {
  const HEADER = read('header/SidebarHeader.tsx');
  const SECTION = read('workspace/WorkspaceSection.tsx');

  it('★ 侧栏从官方命令目录取当前有效键位，不把 shortcuts 变成硬依赖', () => {
    expect(INJECT).toContain('export function shortcutSeat(ctx: DshClientContext)');
    expect(INJECT).toContain("ctx.get('shortcuts')?.catalog ?? NO_SHORTCUTS");
    expect(SIDEBAR).toContain("rows.find((row) => row.id === 'session.new')");
    expect(SIDEBAR).toContain("rows.find((row) => row.id === 'sidebar.left.toggle')");
    expect(SIDEBAR).toContain('newShortcut={newShortcut}');
    expect(SIDEBAR).toContain('toggleShortcut={toggleShortcut}');
  });

  it('★ 新建会话那颗：tooltip 显示键位，按钮 aria-keyshortcuts 同源', () => {
    expect(SECTION).toContain('shortcutKeys={newShortcut?.keys}');
    expect(SECTION).toContain('aria-keyshortcuts={newShortcut?.aria}');
  });

  it('★ 折叠那颗：tooltip 与 aria-keyshortcuts 同源；未绑定时只显示操作名', () => {
    expect(HEADER).toContain('shortcutKeys={props.toggleShortcut?.keys}');
    expect(HEADER).toContain('aria-keyshortcuts={props.toggleShortcut?.aria}');
    expect(HEADER).toContain('aria-label={toggleLabel}');
    expect(HEADER).toContain('<Tip label={toggleLabel}');
  });
});

describe('工作区行标签、tooltip 与全文件夹搜索', () => {
  it('行标签保持目录名主标签 + 别名备注，tooltip 列出文件夹并带工坊提示', () => {
    expect(ROW_LABEL).toContain("<Tip label={tooltip} disabled={tooltip === ''} side=\"right\">");
    expect(ROW_LABEL).toContain('const { dir, name } = displayNameOf(workspace, defaultName)');
    expect(ROW_LABEL).toContain('<span className={styles.dir}>{dir}</span>');
    expect(ROW_LABEL).toContain("{name === '' ? null : <span className={styles.name}>{name}</span>}");
    expect(ROW_LABEL).toContain('tooltip,');
  });

  it('触发器与删除确认沿用目录/别名口径，行菜单读屏用目录名', () => {
    expect(ROW_ACTION).toContain(
      "aria-label={t('project.menu.row', { name: displayNameOf(workspace, t('project.group.defaultWorkspace')).dir })}",
    );
    expect(MENU).toContain("displayTitle: name === '' ? dir : name");
  });
});

describe('项目切换器的分组标题', () => {
  it('★ 默认工作区那组叫「其他」，默认工作区自己的名字不变', () => {
    expect(dictionaries.zh['project.group.other']).toBe('其他');
    expect(dictionaries.en['project.group.other']).toBe('Other');
    expect(dictionaries.zh['project.group.defaultWorkspace']).toBe('默认工作区');
    expect(dictionaries.en['project.group.defaultWorkspace']).toBe('Default workspace');
  });
});
