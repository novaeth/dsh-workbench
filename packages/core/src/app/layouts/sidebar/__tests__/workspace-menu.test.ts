import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';
import { shouldToggleWorkspaceMenu } from '../workspace-state/workspace-menu-toggle';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const ROW_ACTION = read('workspace/WorkspaceRowAction.tsx');
const ROW_LABEL = read('workspace/WorkspaceRowLabel.tsx');
const ITEMS = read('workspace-state/workspace-items.tsx');
const SWITCHER = `${read('workspace/ProjectSwitcher.tsx')}\n${read('workspace-state/use-project-switcher-state.tsx')}`;
const SIDEBAR = read('Sidebar.tsx');
const MENU = read('workspace/WorkspaceRowMenu.tsx');
const DELETE = read('workspace/WorkspaceDeleteDialog.tsx');
const WRITE = read('workspace-state/use-workspace-write.ts');
const WRITES = read('sidebar-inject.ts');
const CLIENT = read('../../client.tsx');

describe('工作区行的三点菜单：悬停换图标、点开是菜单', () => {
  it('★ 三点那颗挨着行尾开（align=end），开在那一刻量到的按钮右下角', () => {
    expect(ROW_ACTION).toContain('IconEllipsisOutlineRegular');
    expect(ROW_ACTION).not.toContain('IconEditOutlineRegular');
    expect(ROW_ACTION).toContain('aria-haspopup="menu"');
    expect(ROW_ACTION).toContain('const rect = event.currentTarget.getBoundingClientRect()');
    expect(ROW_ACTION).toContain("onMenu({ point: { x: rect.right, y: rect.bottom }, align: 'end', mode: 'toggle' })");
    expect(ROW_ACTION).toContain('data-workspace-menu-trigger=""');
    expect(ROW_ACTION).toContain('aria-expanded={menuOpen}');
    expect(ITEMS).toContain('menuOpen={openMenuId === workspace.workspaceId}');
    expect(SWITCHER).toContain('openMenuId: menu?.workspace.workspaceId ?? null');
  });

  it('★ 三点那颗是 toggle（照 dsh 官方那一条判据）：开着再点同一条就是关，其余都是重新开', () => {
    expect(shouldToggleWorkspaceMenu('toggle', 'w1', 'w1')).toBe(true);
    expect(shouldToggleWorkspaceMenu('toggle', 'w1', 'w2')).toBe(false);
    expect(shouldToggleWorkspaceMenu('toggle', null, 'w1')).toBe(false);
    expect(shouldToggleWorkspaceMenu('open', 'w1', 'w1')).toBe(false);
    expect(MENU).toContain('shouldToggleWorkspaceMenu(open.mode, openFor, workspace.workspaceId)');
    expect(SWITCHER).toContain('setMenu((current) => nextWorkspaceMenu(current, workspace, open))');
  });

  it('★ 菜单不跟行走：行 hover 才在，开菜单时选择器留着（关掉选择器 = 用户点开的那把列表凭空没了）', () => {
    const branch = SWITCHER.slice(
      SWITCHER.indexOf('onMenu: (workspace, open) =>'),
      SWITCHER.indexOf('[sections, currentId,'),
    );

    expect(ITEMS).toContain('onMenu={openMenu}');
    expect(ITEMS).not.toContain('<Menu');
    expect(branch).toContain('setMenu((current) => nextWorkspaceMenu(current, workspace, open))');
    expect(branch).not.toContain('setOpen(false)');
  });

  it('★ 选中一项之后才把选择器收起来（三个动作都收）', () => {
    const branch = SWITCHER.slice(SWITCHER.indexOf('<WorkspaceRowMenu'), SWITCHER.indexOf('{deleting === null'));

    expect(branch.match(/setOpen\(false\)/g)).toHaveLength(3);
    expect(branch).toContain('onEdit(workspace.workspaceId)');
    expect(branch).toContain('onArchiveAll(workspace.workspaceId)');
    expect(branch).toContain('setDeleting(workspace)');
  });

  it('★ 菜单本体挂在开关上（SelectField 的兄弟），两条路都只认坐标：锚在元素上会在选择器一关时被人连锚点一起收走', () => {
    expect(SWITCHER).toContain('<WorkspaceRowMenu');
    expect(MENU).toContain('<Menu');
    expect(MENU).toContain('portal');
    expect(MENU).not.toContain('anchorRef');
    expect(MENU).toContain('anchorPoint: point');
    expect(MENU).toContain('createPortal(menu, document.body)');
    expect(MENU).not.toContain('getBoundingClientRect');
  });

  it('★ 关菜单这件事归菜单自己（window 捕获）：别的弹层先关、或事件被谁 stop 掉，都带不走它', () => {
    expect(MENU).toContain("window.addEventListener('pointerdown', dismiss, true)");
    expect(MENU).toContain("window.addEventListener('keydown', escape, true)");
    expect(MENU).toContain("node.closest(`.${styles.list}`) !== null");
    expect(MENU).toContain('listClassName={styles.list}');
    expect(MENU).toContain("if (event.key !== 'Escape') return");
    expect(MENU).toContain('event.preventDefault()');
  });

  it('★ 那张卡上的 .list 是承重的：类没了 styles.list 就是 undefined，点自己那一项也会先关菜单（click 不再产生）', () => {
    expect(read('workspace/WorkspaceRowMenu.module.css')).toContain('.list {');
    expect(read('workspace/WorkspaceRowMenu.module.css')).toContain('.portalRoot {');
    expect(MENU).toContain('listClassName={styles.list}');
  });

  it('★ 菜单根节点不挂在行里：关着时 display: contents，开着（point 模式）固定 0×0，都不占行盒', () => {
    expect(MENU).toContain('className={point === undefined ? styles.portalRoot : undefined}');
    expect(MENU).toContain('createPortal(menu, document.body)');
    expect(MENU).not.toContain('className={styles.anchor}');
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

  it('★ 列表开着或收窄成图标时不出这颗钮（那时开关被搜索框顶掉 / 本来只有一个图标）', () => {
    expect(SWITCHER).toContain('const triggerWorkspace = compact || open ? null : current');
    expect(SWITCHER).toContain('{triggerWorkspace === null ? null : (');
  });

  it('★ 列表关掉那一刻按指针重对一次 hover：触发器开着时被搜索框顶掉，pointerleave 收不到（切完工作区，三点会一直挂着，箭头回不来）', () => {
    const sync = SWITCHER.slice(SWITCHER.indexOf('const triggerAreaRef'), SWITCHER.indexOf('const currentId'));

    expect(sync).toContain('if (open) return');
    expect(sync).toContain("setTriggerHover(triggerAreaRef.current?.matches(':hover') ?? false)");
    expect(sync).toContain('setHoverId(null)');
    expect(sync).toContain('}, [open]);');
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
    expect(SIDEBAR).toContain('workspaceRecencyOf({ items, sessions, archivedIds: archivedSet })');
    expect(SIDEBAR).toContain('recency={recency}');
    expect(SWITCHER).toContain('recency: ReadonlyMap<string, number>');
    expect(SWITCHER).toContain('rankOf: (workspace) => attentionListRank(ordering.attention.get(workspace.workspaceId))');
    expect(SWITCHER).toContain('recencyOf: (workspace) => ordering.recency.get(workspace.workspaceId) ?? 0');
  });

  it('★ 打开那一刻冻结排序键：开着不重排，圆点仍读实时状态', () => {
    expect(SWITCHER).toContain(
      'setFrozenOrder(next ? { attention: attention.byWorkspace, recency } : null)',
    );
    expect(SWITCHER).toContain('frozenOrder ?? { attention: attention.byWorkspace, recency }');
  });

  it('★ 打开时滚到该去的那行：待审批/有结果取最高优先级（同档取先出现的），只有在跑或无状态就回退当前工作区，没当前就传 null', () => {
    expect(ROW_LABEL).toContain("row.scrollIntoView({ block: 'nearest', inline: 'nearest' })");
    expect(ROW_LABEL).toContain('if (revealRef.current)');
    expect(ITEMS).toContain('reveal={workspace.workspaceId === revealId}');
    expect(SWITCHER).toContain(
      "if (own === undefined || own.severity === 'ongoing') return Number.POSITIVE_INFINITY",
    );
    expect(SWITCHER).toContain('revealTargetOf(sections, rankOf, current)?.workspaceId ?? null');
    expect(SWITCHER).toContain('initialSelectedId={revealId}');
  });
});

describe('右键工作区那一项：跟 dsh 官方同一套（指针位置开菜单，键盘也认）', () => {
  it('★ 右键在指针处开菜单，不是浏览器菜单；开在指针右下（align=start）', () => {
    expect(ROW_LABEL).toContain("row.addEventListener('contextmenu', context)");
    expect(ROW_LABEL).toContain('event.preventDefault()');
    expect(ROW_LABEL).toContain('event.stopPropagation()');
    expect(ROW_LABEL).toContain("menuRef.current?.({ point, align: 'start', mode: 'open' })");
    expect(MENU).toContain("align={target?.align ?? 'end'}");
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

describe('菜单里的三项对齐官方：编辑工作区 / 归档所有会话 / 删除工作区', () => {
  it('★ 顺序固定：编辑、归档所有会话、分隔线、危险色删除', () => {
    const edit = MENU.indexOf("id: 'edit'");
    const archive = MENU.indexOf("id: 'archiveAllSessions'");
    const remove = MENU.indexOf("id: 'delete'");

    expect(edit).toBeGreaterThan(-1);
    expect(archive).toBeGreaterThan(edit);
    expect(remove).toBeGreaterThan(archive);
    expect(MENU).toContain("{ type: 'separator', id: 'workspace-menu-separator' }");
    expect(MENU.slice(remove)).toContain('danger: true');
    expect(MENU).toContain('IconTrashOutlineRegular');
    expect(MENU).toContain('IconEditOutlineRegular');
    expect(MENU).toContain('IconArchiveOutlineRegular');
    expect(MENU).not.toContain("id: 'alias'");
    expect(MENU).not.toContain("id: 'reveal'");
  });

  it('★ 文案跟官方 workspace 菜单一致，不再有别名与打开位置', () => {
    expect(MENU).toContain("t('project.menu.edit')");
    expect(MENU).toContain("t('project.menu.archiveAllSessions')");
    expect(MENU).toContain("t('project.menu.delete')");
    expect(dictionaries.zh['project.menu.edit']).toBe('编辑工作区…');
    expect(dictionaries.en['project.menu.edit']).toBe('Edit workspace…');
    expect(dictionaries.zh['project.menu.archiveAllSessions']).toBe('归档所有会话');
    expect(dictionaries.en['project.menu.archiveAllSessions']).toBe('Archive all sessions');
    expect(dictionaries.zh['project.menu.delete']).toBe('删除工作区');
    expect(dictionaries.en['project.menu.delete']).toBe('Delete workspace');
    expect(SWITCHER).not.toContain('WorkspaceAliasDialog');
    expect(MENU).not.toContain('fileManager');
  });

  it('★ 三项按官方 workspace 权限显隐；归档所有会话在全部已归档时禁用', () => {
    expect(MENU).toContain("workspaceAccess(workspace.workspaceId, 'workspace/rename')");
    expect(MENU).toContain("workspaceAccess(workspace.workspaceId, 'workspace/archiveAllSessions')");
    expect(MENU).toContain("workspaceAccess(workspace.workspaceId, 'workspace/delete')");
    expect(MENU).toContain('workspace.sessionIds.every((id) => archivedIds.has(id))');
    expect(SIDEBAR).toContain('allArchivedIds');
    expect(SIDEBAR).toContain('archivedIds={allArchivedIds}');
    expect(SIDEBAR).toContain('workspaceAccess={props.workspaceAccess}');
  });
});

describe('删除工作区：点菜单不删，二次确认之后才删', () => {
  it('★ 菜单那一项只把目标交给开关，绝不直接删', () => {
    const branch = MENU.slice(MENU.indexOf("if (id === 'delete')"), MENU.indexOf('items={items}'));

    expect(branch).toContain('onDelete(workspace)');
    expect(branch).not.toContain('workspaces.delete');
    expect(SWITCHER).toContain('onDelete={(workspace) => {');
    expect(SWITCHER).toMatch(/setDeleting\(workspace\)/);
    expect(SWITCHER).toMatch(/onConfirm=\{\(\) => onDelete\(deleting\.workspaceId\)\}/);
  });

  it('★ 确认在对话框里：模态 + 一颗危险色确认键 + 取消键', () => {
    expect(DELETE).toContain('<Modal');
    expect(DELETE).toContain("t('project.delete.title'");
    expect(DELETE).toContain("t('project.delete.description'");
    expect(DELETE).toContain("'project.delete.confirm'");
    expect(DELETE).toContain("'project.delete.cancel'");
    expect(DELETE).toContain('className="wb-dangerAction"');
    expect(DELETE).toContain('onClick={submit}');
    expect(DELETE).toContain('useWorkspaceWrite(onConfirm, onClose)');
  });

  it('★ 失败落在对话框里，不在控制台', () => {
    expect(DELETE).toContain("t('project.delete.failed')");
    expect(WRITE).toContain('setFailed(true)');
    expect(dictionaries.zh['project.delete.failed']).toBe('删除失败，请重试。');
  });
});

describe('写口接线：编辑走 uiWorkspace.editProject，归档走 archiveAllSessions，删除走 workspaces.delete', () => {
  it('★ 编辑工作区打开官方编辑对话框，不改本地别名', () => {
    expect(CLIENT).toContain('...workspaceWrites(ctx)');
    expect(WRITES).toContain('ctx.uiWorkspace.editProject(workspaceId as WorkspaceId)');
    expect(WRITES).not.toContain('renameWorkspace');
  });

  it('★ 归档所有会话调用官方写口，成功/有任务/失败各有提示', () => {
    expect(WRITES).toContain('ctx.uiWorkspace.archiveAllSessions(workspaceId as WorkspaceId)');
    expect(WRITES).toContain("'project.archive.done.one'");
    expect(WRITES).toContain("'project.archive.active.one'");
    expect(WRITES).toContain("notify(t('project.archive.failed'), false)");
    expect(dictionaries.zh['project.archive.done.one']).toBe('已归档 {n} 个会话');
    expect(dictionaries.en['project.archive.done.other']).toBe('Archived {n} sessions');
    expect(dictionaries.zh['project.archive.failed']).toBe('归档失败，请稍后重试');
  });

  it('★ 三项权限读 dsh 的 remoteAccess，不自己猜', () => {
    expect(WRITES).toContain("ctx.get('remoteAccess')");
    expect(WRITES).toContain("access.source('workspace', workspaceId, action).getSnapshot()");
  });

  it('★ 删完才算：deleteWorkspace 只认“不抛错”这一种成功', () => {
    expect(WRITES).toContain('await ctx.workspaces.delete(workspaceId as WorkspaceId)');
  });

  it('★ 打开位置已移除：不再依赖 remote:desktopFiles 与 reveal 写口', () => {
    expect(CLIENT).not.toContain("'remote:desktopFiles'");
    expect(WRITES).not.toContain('revealWorkspace');
    expect(WRITES).not.toContain('desktopFiles');
  });
});
