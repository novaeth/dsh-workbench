import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en, zh } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const SIDEBAR = read('Sidebar.tsx');
const GROUP = read('recent/RecentGroup.tsx');
const GROUP_CSS = read('recent/RecentGroup.module.css');
const ROW = read('session/SessionRow.tsx');
const ROW_CSS = read('session/SessionRow.module.css');
const LIST = read('session/SessionList.tsx');

describe('最近分组首屏：跨工作区按会话活跃时间', () => {
  it('★ 放在面板列表之后、项目切换器之前', () => {
    expect(SIDEBAR).toContain("import { RecentGroup } from './recent/RecentGroup'");
    expect(SIDEBAR.indexOf('<RecentGroup')).toBeGreaterThan(SIDEBAR.indexOf('<PanelList'));
    expect(SIDEBAR.indexOf('<RecentGroup')).toBeLessThan(SIDEBAR.indexOf('<ProjectSwitcher'));
  });

  it('★ 数据只从全量会话快照派生，不读状态；空成员整组不渲染', () => {
    expect(GROUP).toContain('recentSessions({');
    expect(GROUP).toContain('workspaces,');
    expect(GROUP).toContain('list: sessions,');
    expect(GROUP).toContain('archivedIds,');
    expect(GROUP).not.toContain('useSessionStatus');
    expect(GROUP).toContain('recent.rows.length === 0');
    expect(GROUP).toContain('recent.visible');
  });

  it('★ 行复用现有会话行：交两行 meta、选中态与打开/菜单回调，不另写一套行', () => {
    expect(GROUP).toContain("import { SessionRow } from '../session/SessionRow'");
    expect(GROUP).toContain('<SessionRow');
    expect(GROUP).not.toContain('HoverCard');
    expect(GROUP).not.toContain('StateDot');
    expect(GROUP).toContain('relativeTimeCompact(entry.row.updatedAt, t)');
    expect(GROUP).toContain('entry.workspace');
    expect(GROUP).toContain('active={entry.row.id === currentId}');
    expect(GROUP).toContain('onOpen={openSession}');
    expect(GROUP).toContain('openSessionMenu={openSessionMenu}');
    expect(GROUP).toContain('useContextMenu={useContextMenu}');
    expect(GROUP).toContain('useSessionMenuTarget={useSessionMenuTarget}');
    expect(GROUP).toContain('renderSlot={renderSlot}');
    expect(GROUP).toContain("role=\"tree\"");
    expect(GROUP).toContain("aria-label={t('recent.list.label')}");
  });

  it('★ 会话行组件单独成件：列表与新分组共用同一份，旧列表里不再自带第二份', () => {
    expect(LIST).toContain("import { SessionRow } from './SessionRow'");
    expect(LIST).not.toContain('function SessionRow');
    expect(ROW).toContain('export function SessionRow');
    expect(ROW).toContain('readonly meta?: string | undefined;');
  });

  it('★ 两行变体：标题在上、工作区 · 时间在下；时间不再占右格，行高固定', () => {
    expect(ROW).toContain('styles.rowMeta');
    expect(ROW).toContain('styles.body');
    expect(ROW).toContain('styles.meta');
    expect(ROW).toContain('const twoLine = meta !== undefined;');
    expect(ROW).toContain('twoLine ?');
    expect(ROW_CSS).toContain('.rowMeta');
    expect(ROW_CSS).toContain('height: var(--wb-len-44)');
    expect(ROW_CSS).toContain('.meta');
    expect(ROW_CSS).toContain('text-overflow: ellipsis');
    expect(ROW_CSS).not.toMatch(/\.meta[^{]*\{[^}]*display:\s*none/);
  });

  it('★ 分组自己的样式：可折叠标题、有自己外壳、没有字面色值', () => {
    expect(GROUP_CSS).toContain('.group');
    expect(GROUP_CSS).toContain('.head');
    expect(GROUP_CSS).toContain('var(--dsw-alias-label-tertiary)');
    expect(GROUP_CSS).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('★ 中英文案齐全', () => {
    expect(zh['recent.title']).toBe('最近');
    expect(en['recent.title']).toBe('Recent');
    expect(zh['recent.list.label']).toBe('最近会话');
    expect(en['recent.list.label']).toBe('Recent sessions');
  });
});
