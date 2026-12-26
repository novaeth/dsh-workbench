import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const ROW_ACTION = read('workspace/WorkspaceRowAction.tsx');
const ROW_LABEL = read('workspace/WorkspaceRowLabel.tsx');
const ITEMS = read('workspace-state/workspace-items.tsx');
const SWITCHER = read('workspace/ProjectSwitcher.tsx');
const STATE = read('workspace-state/use-project-switcher-state.tsx');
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
    expect(ITEMS).toContain('menuOpen={openMenuId === workspace.workspaceId}');
    expect(STATE).toContain('openMenuId: menuWorkspaceId');
  });

  it('★ 菜单由官方 workspace target 打开：kind / workspaceId / path / displayTitle 都带上', () => {
    expect(INJECT).toContain('export function workspaceMenuSeat(ctx: DshClientContext)');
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
    expect(SWITCHER).toContain("mode: 'open'");
  });

  it('★ 工作区菜单 target 和 active 通过官方 contextMenus 服务走，自绘菜单已删', () => {
    expect(CLIENT).toContain('workspaceMenu = workspaceMenuSeat(ctx)');
    expect(CLIENT).toContain('shortcutSeat(ctx)');
    expect(CLIENT).toContain('...workspaceMenu,');
    expect(CLIENT).toContain('hooks: { ...sessionMenu.hooks, ...workspaceMenu.hooks, ...shortcuts.hooks }');
    expect(INJECT).toContain('hooks: { workspaceMenu: menu.state }');
    expect(INJECT).toContain('sessionMenuOpener: menus()?.opener ?? NO_MENU_OPENER');
    expect(INJECT).toContain('opener === undefined ? undefined : { opener }');
    expect(SIDEBAR).toContain('openWorkspaceMenu={props.openWorkspaceMenu}');
    expect(SIDEBAR).toContain('useWorkspaceMenu={props.useWorkspaceMenu}');
    expect(MENU).toContain('menus.resolve(target)');
    expect(MENU).not.toContain('<Menu');
    expect(MENU).not.toContain('@deepseek-ai/dsh-client-ui-primitives');
    expect(SWITCHER).not.toContain('WorkspaceMenuSelection');
    expect(INJECT).not.toContain('selectWorkspaceMenu');
    expect(SWITCHER).not.toContain('WorkspaceRowMenu');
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
    expect(STATE).not.toContain("document.addEventListener('click'");
    expect(MENU).toContain('deleteTargetOf');
    expect(MENU).toContain("action.id.startsWith('workspace.delete/')");
    expect(MENU).toContain('afterContent !== true');
    expect(MENU).toContain('matchesWorkspaceDeleteRow');
    expect(SWITCHER).toContain('<WorkspaceDeleteDialog');
    expect(INJECT).not.toContain("ctx.locale.bind('workspace')('delete.workspace')");
    expect(INJECT).not.toContain('deleteWorkspaceLabel');
    expect(INJECT).toContain("access.source('workspace', workspace.workspaceId as WorkspaceId, 'workspace/delete').getSnapshot()");
    expect(INJECT).toContain('ctx.workspaces.list.getSnapshot().items.find');
    expect(SIDEBAR).toContain('deleteWorkspace={props.deleteWorkspace}');
    expect(SIDEBAR).toContain('dismissWorkspaceDelete={props.dismissWorkspaceDelete}');
    expect(SIDEBAR).not.toContain('closeWorkspaceMenu');
    expect(SIDEBAR).not.toContain('selectWorkspaceMenu');
  });

  it('★ 选删除只是开确认框：真正删要等对话框确认那一下', () => {
    expect(MENU).not.toContain('deleteWorkspace');
    expect(MENU).toContain('deleteRequest: workspace');
    expect(STATE).not.toContain('setDeleting');
    expect(SWITCHER).not.toContain('deleteWorkspace(workspaceId)');
    expect(SWITCHER).toContain('onConfirm={() => deleteWorkspace(deleteRequest.workspaceId)}');
  });

  it('★ 菜单开着时三点留着；关掉菜单（选中或点外面）只有选择器跟着收起', () => {
    expect(STATE).toContain('if (open) return;');
    expect(STATE).toContain("setTriggerHover(triggerAreaRef.current?.matches(':hover') ?? false)");
    expect(STATE).toContain('setHoverId(null)');
    expect(STATE).toContain('}, [open]);');
    expect(STATE).toContain(
      'if (previousMenu.current !== null && menuWorkspaceId === null && !pointerInPicker.current) setOpen(false);',
    );
    expect(STATE).toContain("document.addEventListener('pointerdown', reset, true)");
    expect(STATE).toContain('markPointerInPicker');
    expect(SWITCHER).toContain('onPointerDownCapture={markPointerInPicker}');
    expect(STATE).toContain('previousMenu.current = menuWorkspaceId;');
    expect(STATE).toContain('}, [menuWorkspaceId]);');
    expect(STATE).toContain('onMenu: openWorkspaceMenu');
    expect(SWITCHER).toContain('openWorkspaceMenu(triggerWorkspace, next)');
    expect(SWITCHER).toContain('useWorkspaceMenu');
    expect(SWITCHER).not.toContain('setMenu(');
  });

  it('★ 下拉里开工作区菜单：下拉不关，选择器忽略官方菜单里的指针按下', () => {
    expect(SWITCHER).toContain('isExternalTrigger={pickerExternalTrigger}');
    expect(SWITCHER).toContain('menuWorkspaceId !== null');
    expect(SWITCHER).toContain("node.closest('[role=\"menu\"][data-context-menu]') !== null");
    expect(SWITCHER).not.toContain('openWorkspaceMenuFromPicker');
  });
});

describe('选择工作区那颗开关：hover 换成三点、点它开菜单、右键也开', () => {
  it('★ hover 时箭头让位给三点：叠的就是行里那颗 WorkspaceRowAction', () => {
    expect(SWITCHER).toContain('chevronHidden={triggerActionActive}');
    expect(SWITCHER).toContain('<WorkspaceRowAction');
    expect(SWITCHER).toContain('onPointerEnter={compact ? undefined : () => setTriggerHover(true)}');
    expect(SWITCHER).toContain('onPointerLeave={compact ? undefined : () => setTriggerHover(false)}');

    const css = read('workspace/ProjectSwitcher.module.css');
    expect(css).toContain('.triggerAreaActive .triggerAction');
    expect(css).toContain('.rowAction {');
  });

  it('★ 列表开着、收窄成图标或还在加载时不出这颗钮', () => {
    expect(STATE).toContain(
      'const triggerWorkspace = compact || open || ungroupedActive || loading ? null : current',
    );
    expect(SWITCHER).toContain('{triggerWorkspace === null ? null : (');
    expect(STATE).toContain('triggerWorkspace !== null && menuWorkspaceId === triggerWorkspace.workspaceId');
    expect(SWITCHER).toContain('compact || loading || ungrouped?.active === true');
  });

  it('★ 列表关掉那一刻按指针重对一次 hover：触发器开着时被搜索框顶掉，pointerleave 收不到（切完工作区，三点会一直挂着，箭头回不来）', () => {
    expect(STATE).toContain('if (open) return;');
    expect(STATE).toContain("setTriggerHover(triggerAreaRef.current?.matches(':hover') ?? false)");
    expect(STATE).toContain('setHoverId(null)');
    expect(STATE).toContain('}, [open]);');
    expect(SWITCHER).toContain('ref={triggerAreaRef}');
  });

  it('★ 右键开关本身：开在指针处，走 open 不走 toggle，也不弹浏览器菜单', () => {
    expect(SWITCHER).toContain('onContextMenu={');
    expect(SWITCHER).toContain('x: event.clientX, y: event.clientY');
    expect(SWITCHER).toContain("align: 'start'");
    expect(SWITCHER).toContain("mode: 'open'");
    expect(SWITCHER).toContain('event.preventDefault()');
    expect(SWITCHER).toContain('event.stopPropagation()');
  });
});

describe('工作区列表的排序与定位', () => {
  it('★ 排序键：档位 → 最近活动 → 宿主顺序；最近活动在侧栏算好传下来', () => {
    expect(SIDEBAR).toContain('workspaceSortRecencyOf({ items, sessions, archivedIds: archivedSet })');
    expect(SIDEBAR).toContain('recency={recency}');
    expect(SWITCHER).toContain('recency: ReadonlyMap<string, number>');
    expect(STATE).toContain('rankOf: (workspace) => attentionListRank(ordering.attention.get(workspace.workspaceId))');
    expect(STATE).toContain('recencyOf: (workspace) => ordering.recency.get(workspace.workspaceId) ?? 0');
  });

  it('★ 打开那一刻冻结排序键：开着不重排，圆点仍读实时状态', () => {
    expect(SWITCHER).toContain('setFrozenOrder(next ? { attention: attention.byWorkspace, recency } : null)');
    expect(STATE).toContain('frozenOrder ?? { attention: attention.byWorkspace, recency }');
  });

  it('★ 打开时滚到该去的那行：待审批/有结果取最高优先级（同档取先出现的），只有在跑或无状态就回退当前工作区，没当前就传 null', () => {
    expect(ROW_LABEL).toContain("row.scrollIntoView({ block: 'nearest', inline: 'nearest' })");
    expect(ROW_LABEL).toContain('if (revealRef.current)');
    expect(ITEMS).toContain('reveal={workspace.workspaceId === revealId}');
    expect(STATE).toContain("if (own === undefined || own.severity === 'ongoing') return Number.POSITIVE_INFINITY");
    expect(STATE).toContain('revealTargetOf(sections, rankOf, current)?.workspaceId ?? null');
    expect(SWITCHER).toContain('initialSelectedId={revealId}');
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
  const HEADER = read('SidebarHeader.tsx');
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
    expect(ITEMS).toContain('tooltip={tooltips.get(workspace.workspaceId) ?? \'\'}');
    expect(ITEMS).toContain('workspace={workspace}');
    expect(STATE).toContain("const { dir, name } = displayNameOf(workspace, t('project.group.defaultWorkspace'));");
    expect(STATE).toContain('workspaceTooltipOf(workspace, environments, t)');
    expect(STATE).toContain('triggerTooltip:');
  });

  it('触发器与删除确认沿用目录/别名口径，行菜单读屏用目录名', () => {
    expect(SWITCHER).toContain(
      '<FolderGlyph compact={compact} attention={attention} t={t} tooltip={triggerTooltip} />',
    );
    expect(SWITCHER).toContain("<Tip label={tooltip} disabled={tooltip === ''}>");
    expect(SWITCHER).toContain('<WorkspaceRowAction');
    expect(SWITCHER).toContain('workspace={triggerWorkspace}');
    expect(SWITCHER).toContain('workspace={deleteRequest}');
    expect(ROW_ACTION).toContain(
      "aria-label={t('project.menu.row', { name: displayNameOf(workspace, t('project.group.defaultWorkspace')).dir })}",
    );
    expect(MENU).toContain("displayTitle: name === '' ? dir : name");
  });

  it('搜索覆盖 environment 的全部文件夹（按工作区带的 environments 过滤）', () => {
    expect(SWITCHER).toContain("matchWorkspaces([workspace], query, environments, t('project.group.defaultWorkspace'))");
  });
});
