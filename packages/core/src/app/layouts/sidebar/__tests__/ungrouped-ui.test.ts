import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en, zh } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const SIDEBAR = read('Sidebar.tsx');
const GROUPS = read('../../../modules/sessions/model/session-groups.ts');
const SWITCHER = read('workspace/ProjectSwitcher.tsx');
const STATE = read('workspace-state/use-project-switcher-state.tsx');
const ITEMS = read('workspace-state/workspace-items.tsx');
const GROUP = read('recent/RecentGroup.tsx');
const SECTION = read('workspace/WorkspaceSection.tsx');
const INTAKE = read('workspace-state/workspace-intake.ts');

describe('自定义左栏的未分组分组', () => {
  it('★ 从会话快照派生：不属于任何工作区的普通会话；当前会话未分组时左栏自动跟过去', () => {
    expect(SIDEBAR).toContain('sessionGroupSceneOf({ workspaces: items, sessions, archivedIds: archivedSet })');
    expect(SIDEBAR).toContain('const { ungroupedWorkspace, hasUngrouped, displayUngrouped, listWorkspaces } = groupScene;');
    expect(GROUPS).toContain('unassignedSessionIds(input.workspaces, Object.keys(input.sessions.byId))');
    expect(GROUPS).toContain('workspaceOfSession(input.workspaces, currentRowId) === null');
    expect(GROUPS).toContain('const displayUngrouped = currentIsUngrouped && hasUngrouped;');
    expect(SIDEBAR).toContain('displayUngrouped ? ungroupedWorkspace : current');
    expect(GROUPS).toContain('workspaceId: UNGROUPED_GROUP_ID');
    expect(SIDEBAR).toContain('workspaces={listWorkspaces}');
  });

  it('★ 刷新时会话还没到时切换器显示加载，不猜上次的分组；当前分组只由会话与工作区快照算出来', () => {
    expect(SIDEBAR).toContain("const pendingRead = workspacePhase === 'pending' || sessions.phase === 'pending';");
    expect(SIDEBAR).not.toContain('currentRowSessionId');
    expect(GROUPS).toContain('const currentRowId = currentRowSessionId(input.sessions);');
    expect(SIDEBAR).not.toContain('localStorage');
    expect(SIDEBAR).not.toContain('readSidebarGroupId');
    expect(SIDEBAR).toContain('switcherLoading: pendingRead,');
    expect(SIDEBAR).toContain('loading={switcherLoading}');
    expect(SIDEBAR).toContain('pending={switcherLoading}');
    expect(SWITCHER).toContain('loading={loading}');
    expect(SWITCHER).toContain("loadingText={compact ? '' : t('project.loading')}");
    expect(zh['project.loading']).toBe('正在加载工作区列表…');
    expect(en['project.loading']).toBe('Loading workspace list…');
  });

  it('★ 快照没到时搜索和新会话也先收起，等当前工作区确定后再出来', () => {
    expect(SIDEBAR).toContain('loading={switcherLoading}');
    expect(SECTION).toContain('readonly loading?: boolean | undefined;');
    expect(SECTION).toContain('{canCreateSession && !loading ? (');
    expect(SECTION).toContain('{loading ? null : (');
    expect(SECTION).toContain('<SessionSearch');
  });

  it('★ 项目切换器把它当特殊分组：有未分组会话才出现，当前是它时不弹工作区菜单、不显示三点', () => {
    expect(ITEMS).toContain('const ungroupedRow = (item: UngroupedItem, group: string | undefined): SelectFieldOption =>');
    expect(ITEMS).toContain('value: item.id,');
    expect(ITEMS).toContain('label: item.label,');
    expect(ITEMS).toContain("section.id !== 'defaultWorkspace' || ungrouped === undefined");
    expect(ITEMS).toContain('return [...own, ungroupedRow(ungrouped, section.heading ?? undefined)];');
    expect(STATE).toContain("const currentId = ungroupedActive ? ungroupedId : (current?.workspaceId ?? '');");
    expect(STATE).toContain(
      'const triggerWorkspace = compact || open || ungroupedActive || loading ? null : current;',
    );
    expect(STATE).toContain('ungrouped: ungroupedPresent ? { id: ungroupedId, label: ungroupedLabel } : undefined,');
    expect(STATE).toContain('if (ungroupedActive) return ungroupedId;');
    expect(STATE).toContain('ungroupedActive');
    expect(STATE).toContain('? ungroupedLabel');
    expect(SWITCHER).toContain('option.value === ungrouped.id');
    expect(SWITCHER).toContain('compact || loading || ungrouped?.active === true');
    expect(SIDEBAR).toContain('ungrouped={{');
    expect(SIDEBAR).toContain('label: t(UNGROUPED_LABEL_KEY),');
    expect(SIDEBAR).toContain('present: hasUngrouped || displayUngrouped,');
    expect(SIDEBAR).toContain('active: displayUngrouped,');
  });

  it('★ 选中未分组走和切工作区同一条路：打开组内最该看的会话，不写工作区选择、也不在组内新建会话', () => {
    expect(INTAKE).toContain('if (workspaceId === UNGROUPED_GROUP_ID) {');
    expect(INTAKE).toContain('attentionSessionIdOf({');
    expect(INTAKE).toContain('firstSessionIdOf(input.ungroupedWorkspace, input.sessions, input.archivedIds)');
    expect(INTAKE).toContain('if (picked !== null) input.openSession(picked);');
    expect(SIDEBAR).toContain('canCreateSession={canCreateSession && !displayUngrouped}');
  });

  it('★ 最近分组给未分组行标出“未分组”，中英文都有', () => {
    expect(GROUP).toContain('entry.ungrouped === true');
    expect(GROUP).toContain('t(UNGROUPED_LABEL_KEY)');
    expect(zh['session.group.ungrouped']).toBe('未分组');
    expect(en['session.group.ungrouped']).toBe('Ungrouped');
  });
});
