import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en, zh } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const SIDEBAR = read('Sidebar.tsx');
const GROUP = read('recent/RecentGroup.tsx');
const GROUP_CSS = read('recent/RecentGroup.module.css');
const PREFS = read('recent/recent-prefs.ts');
const SEATS = read('recent/recent-seats.ts');
const SEATS_HOOK = read('recent/use-recent-seats.ts');
const SEAT_MODEL = read('../../../modules/sessions/model/recent-seats.ts');
const HOST_SEATS = read('../../../modules/sessions/model/recent-seat-host.ts');
const ROW = read('session/SessionRow.tsx');
const ROW_CSS = read('session/SessionRow.module.css');
const LIST = read('session/SessionList.tsx');
const SCROLL = read('session/scroll-active-row.ts');
const SETTINGS_SECTION = read('../workbench-settings/rows/WorkbenchSettingsSection.tsx');
const LIMIT_ITEM = read('../workbench-settings/items/RecentLimitItem.tsx');

function ruleOf(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  return source.slice(start, source.indexOf('}', start));
}

describe('最近分组首屏：跨工作区抢位顺序', () => {
  it('★ 放在面板列表之后、工作区行之前；宽态一直出现', () => {
    expect(SIDEBAR).toContain("import { RecentGroup } from './recent/RecentGroup'");
    expect(SIDEBAR.indexOf('<RecentGroup')).toBeGreaterThan(SIDEBAR.indexOf('<PanelList'));
    expect(SIDEBAR.indexOf('<RecentGroup')).toBeLessThan(SIDEBAR.indexOf('<ProjectSwitcher'));
    expect(SIDEBAR).not.toContain("wide && search.query.trim() === '' ? (");
    expect(SIDEBAR.match(/<RecentGroup/g)).toHaveLength(1);
  });

  it('★ 成员只从全量会话快照派生，排序吃抢位顺序；不接长任务/置顶/选中；空成员整组不渲染', () => {
    const start = GROUP.indexOf('recentSessions({');
    const sortingCall = GROUP.slice(start, GROUP.indexOf('})', start));
    expect(GROUP).toContain('recentSessions({');
    expect(GROUP).toContain('workspaces,');
    expect(GROUP).toContain('list: sessions,');
    expect(GROUP).toContain('archivedIds,');
    expect(sortingCall).toContain('orderIds');
    expect(sortingCall).not.toContain('statusById');
    expect(sortingCall).not.toContain('longTasks');
    expect(sortingCall).not.toContain('pinnedIds');
    expect(GROUP).toContain('[workspaces, sessions, archivedIds, orderIds, orderRows, orderLoaded],');
    expect(GROUP).not.toContain('useSessionStatus');
    expect(GROUP).toContain('rows.length === 0');
    expect(GROUP).toContain('recentSessionsWindow(');
  });

  it('★ 抢位顺序由宿主内存持有：客户端只读快照并订阅事实；长任务/置顶不参与', () => {
    expect(SIDEBAR).toContain("import { useRecentSeats } from './recent/use-recent-seats'");
    expect(SIDEBAR).toContain('const recentSeats = useRecentSeats();');
    expect(SIDEBAR).toContain('orderIds={recentSeats.order}');
    expect(SIDEBAR).toContain('orderRows={recentSeats.rows}');
    expect(SIDEBAR).toContain('orderLoaded={recentSeats.loaded}');
    expect(SIDEBAR.indexOf('useRecentSeats(')).toBeLessThan(SIDEBAR.indexOf('{wide ? ('));
    expect(SEATS).not.toContain('localStorage');
    expect(SEATS).not.toContain('STORAGE_KEY');
    expect(SEATS).not.toContain('apiPost');
    expect(SEATS).not.toContain('updatedAt');
    expect(SEATS).not.toContain('longTasks');
    expect(SEATS).not.toContain('pinnedIds');
    expect(SEATS).toContain('readRecentSeats');
    expect(SEATS).toContain('subscribeFact');
    expect(SEATS).toContain('getSnapshot');
    expect(SEATS).toContain('orderSnapshot');
    expect(SEATS).toContain('refresh');
    expect(SEATS_HOOK).not.toContain('sync(');
    expect(SEATS_HOOK).toContain('useSyncExternalStore(recentSeatsStore.subscribe, recentSeatsStore.getSnapshot)');
    expect(HOST_SEATS).toContain('createRecentSeatStore');
    expect(HOST_SEATS).toContain('workspaceRegistry');
    expect(HOST_SEATS).toContain('api-session/status');
    expect(HOST_SEATS).toContain('getPendingRemoteEvents');
    expect(HOST_SEATS).toContain('agent/paused');
    expect(HOST_SEATS).toContain('agent/resumed');
    expect(HOST_SEATS).toContain("sessionStatus");
    expect(HOST_SEATS).toContain("domain/changed");
    expect(HOST_SEATS).not.toContain('localStorage');
    expect(HOST_SEATS).not.toContain('apiPost');
    expect(SEAT_MODEL).toContain('syncRecentSeats');
    expect(SEAT_MODEL).not.toContain('longTask');
    expect(SEAT_MODEL).not.toContain('pinned');
  });

  it('★ 行复用现有会话行：交两行 meta、选中态与打开/菜单回调，不另写一套行', () => {
    expect(GROUP).toContain("import { SessionRow } from '../session/SessionRow'");
    expect(GROUP).toContain('<SessionRow');
    expect(GROUP).not.toContain('HoverCard');
    expect(GROUP).not.toContain('StateDot');
    expect(GROUP).toContain('entry.ungrouped === true');
    expect(GROUP).toContain('t(UNGROUPED_LABEL_KEY)');
    expect(GROUP).toContain("t('project.group.defaultWorkspace')");
    expect(GROUP).toContain('active={entry.row.id === currentId}');
    expect(GROUP).toContain('openSession={openSession}');
    expect(GROUP).not.toContain('openSessionMenu');
    expect(GROUP).toContain('renderFactorySlot={renderFactorySlot}');
    expect(GROUP).toContain('useContextMenu={useContextMenu}');
    expect(GROUP).toContain('useSessionMenuTarget={useSessionMenuTarget}');
    expect(GROUP).toContain('renderSlot={renderSlot}');
    expect(GROUP).toContain('role="tree"');
    expect(GROUP).toContain("aria-label={t('recent.list.label')}");
  });

  it('★ 会话行组件单独成件：列表与新分组共用同一份，旧列表里不再自带第二份', () => {
    expect(LIST).toContain("import { SessionRow } from './SessionRow'");
    expect(LIST).not.toContain('function SessionRow');
    expect(ROW).toContain('export function SessionRow');
    expect(ROW).toContain('readonly meta?: string | undefined;');
  });

  it('★ 两行变体：标题在上、工作区名在下；时间统一放在右侧格，行高固定', () => {
    expect(ROW).toContain('styles.rowMeta');
    expect(ROW).toContain('styles.body');
    expect(ROW).toContain('styles.meta');
    expect(ROW).toContain('styles.time');
    expect(ROW.indexOf('styles.time')).toBeGreaterThan(ROW.indexOf('styles.meta'));
    expect(ROW).toContain('const twoLine = meta !== undefined;');
    expect(ROW).toContain('twoLine ?');
    expect(ROW_CSS).toContain('.rowMeta');
    expect(ROW_CSS).toContain('height: var(--wb-len-44)');
    expect(ROW_CSS).toContain('.meta');
    expect(ROW_CSS).toContain('text-overflow: ellipsis');
    expect(ROW_CSS).not.toMatch(/\.meta[^{]*\{[^}]*display:\s*none/);
  });

  it('★ 标题钮用 dsh 的 Button（不手搓按钮材质）；分组自己的样式没有字面色值', () => {
    expect(GROUP).toContain("from '@deepseek-ai/dsh-client-ui-primitives'");
    expect(GROUP).toContain('<Button');
    expect(GROUP).toContain('variant="ghost"');
    expect(GROUP).toContain('size="md"');
    expect(GROUP).toContain('IconChevronDownOutlineRegular');
    expect(GROUP_CSS).toContain('.group');
    expect(GROUP_CSS).toContain('.head');
    expect(GROUP_CSS).toContain('var(--dsw-alias-label-tertiary)');
    expect(GROUP_CSS).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(GROUP_CSS).not.toContain('.head:hover');
    expect(GROUP_CSS).not.toContain('outline-offset');
  });

  it('★ 最近条数可配置：默认 3、设置页有入口、读写走最近分组的偏好仓库', () => {
    expect(PREFS).toContain('export const RECENT_LIMIT_DEFAULT = 3;');
    expect(PREFS).toContain('export const RECENT_LIMIT_MIN = 1;');
    expect(PREFS).toContain('export const RECENT_LIMIT_MAX = 20;');
    expect(PREFS).toContain('STORAGE_KEY_RECENT_LIMIT');
    expect(PREFS).toContain('STORAGE_KEY_RECENT_COLLAPSED');
    expect(SETTINGS_SECTION).toContain("import { RecentLimitItem } from '../items/RecentLimitItem'");
    expect(SETTINGS_SECTION).toContain('<RecentLimitItem t={t} />');
    expect(LIMIT_ITEM).toContain("type=\"number\"");
    expect(LIMIT_ITEM).toContain('min={RECENT_LIMIT_MIN}');
    expect(LIMIT_ITEM).toContain('max={RECENT_LIMIT_MAX}');
    expect(LIMIT_ITEM).toContain('recentPrefsStore.setLimit');
    expect(GROUP).toContain('useSyncExternalStore(recentPrefsStore.subscribe, recentPrefsStore.getSnapshot)');
    expect(GROUP).toContain('prefs.limit');
  });

  it('★ 官方档不显示条数设置，只有自定义左栏才显示', () => {
    expect(LIMIT_ITEM).toContain('useRuntimeSidebarEdition()');
    expect(LIMIT_ITEM).toContain("if (edition === 'official') return null;");
  });

  it('★ 文案用键：组件与设置项引用的键在中英词表里都有，不锁句子', () => {
    for (const key of [
      'recent.title',
      'recent.list.label',
      'recent.expand',
      'recent.collapse',
      'recent.loadMore',
      'recent.limit.nav',
      'recent.limit.lead',
      'recent.limit.label',
    ]) {
      expect(key in zh).toBe(true);
      expect(key in en).toBe(true);
    }
    expect(GROUP).toContain("t('recent.title')");
    expect(GROUP).toContain("t('recent.list.label')");
    expect(GROUP).toContain("t(prefs.collapsed ? 'recent.expand' : 'recent.collapse')");
    expect(LIMIT_ITEM).toContain("t('recent.limit.nav')");
    expect(LIMIT_ITEM).toContain("t('recent.limit.lead')");
    expect(LIMIT_ITEM).toContain("t('recent.limit.label')");
  });
});

describe('最近分组：展开其余、折叠与收起条件', () => {
  it('★ 标题是折叠钮：aria 状态齐全，折叠偏好存进仓库并可刷新保持', () => {
    expect(GROUP).toContain('aria-expanded={!prefs.collapsed}');
    expect(GROUP).toContain('aria-controls="wb-recent-list"');
    expect(GROUP).toContain('recentPrefsStore.setCollapsed(!prefs.collapsed)');
    expect(GROUP).toContain('prefs.collapsed ? null :');
    expect(GROUP_CSS).toContain("aria-expanded='false'");
    expect(GROUP_CSS).toContain('rotate(-90deg)');
  });

  it('★ 展开其余按配置的条数叠加：每点一次多 limit 条，最后一步全开；收起回默认条数', () => {
    expect(GROUP).toContain("import { SessionOverflow } from '../session/SessionOverflow'");
    expect(GROUP).not.toContain('RECENT_EXPAND_STEP');
    expect(GROUP).toContain('const [revealed, setRevealed] = useState<number | null>(null)');
    expect(GROUP).toContain('nextRecentReveal(rows, prefs.limit, revealed)');
    expect(GROUP).toContain('<SessionOverflow');
    expect(GROUP).toContain('hiddenCount={window.hiddenCount}');
    expect(GROUP).toContain('variant="recent"');
    expect(GROUP).toContain('expanded={window.expandedAll}');
    expect(GROUP).toContain('onExpand={expand}');
    expect(GROUP).toContain('onCollapse={collapse}');
    expect(GROUP).toContain('window.hiddenCount > 0 || window.expandedAll');
    expect(GROUP).toContain('setRevealed(null)');
  });

  it('★ 可见条数只按配置条数与展开状态截断：当前会话只同步高亮，不撑开条数也不自动滚动', () => {
    expect(GROUP).toContain('recentSessionsWindow(rows, prefs.limit, revealed)');
    expect(GROUP).not.toContain('recentSessionsWindow(rows, prefs.limit, revealed, currentId)');
    expect(GROUP).not.toContain('nextRecentReveal(rows, prefs.limit, revealed, currentId)');
    expect(GROUP).not.toContain('scroll-active-row');
    expect(GROUP).not.toContain('scrollActiveRowIntoView');
    expect(GROUP).toContain('active={entry.row.id === currentId}');
    expect(SCROLL).toContain('querySelector<HTMLElement>');
    expect(SCROLL).toContain('aria-selected="true"');
    expect(SCROLL).toContain("active?.scrollIntoView({ block: 'center', inline: 'nearest' })");
    expect(LIST).toContain("import { scrollActiveRowIntoView } from './scroll-active-row'");
  });

  it('★ 加载更多与会话列表一样排在最后一项下面，放在滚动列表内部', () => {
    const listStart = GROUP.indexOf('id="wb-recent-list"');
    const rows = GROUP.indexOf('window.visible.map');
    const overflow = GROUP.indexOf('<SessionOverflow');
    const listEnd = GROUP.indexOf('</div>', overflow);
    expect(listStart).toBeGreaterThan(-1);
    expect(rows).toBeGreaterThan(listStart);
    expect(overflow).toBeGreaterThan(rows);
    expect(GROUP.slice(rows, overflow)).not.toContain('</div>');
    expect(listEnd).toBeGreaterThan(overflow);
    expect(GROUP.slice(overflow, listEnd)).toContain('onCollapse={collapse}');
    expect(LIST.indexOf('<SessionOverflow')).toBeGreaterThan(LIST.indexOf('shownRows.map'));
  });

  it('★ 高度固定为三条两行行高加一行加载更多；加载更多只在列表内部滚动，不改变分组高度', () => {
    const list = ruleOf(GROUP_CSS, '.list');
    expect(list).toContain('box-sizing: border-box');
    expect(list).toContain('height: calc(var(--wb-len-132) + var(--wb-len-6) + var(--wb-len-28) + var(--wb-len-1))');
    expect(list).toContain('overflow-y: auto');
    expect(list).toContain('padding-bottom: var(--wb-len-1)');
    expect(list).not.toContain('max-height');
    expect(GROUP).toContain('id="wb-recent-list"');
  });

  it('★ 滚动区两端淡出与会话列表同一套：useScrollEdges + 24px mask，没得滚时不挂 mask', () => {
    expect(GROUP).toContain("import { useScrollEdges } from '../session/use-scroll-edges'");
    expect(GROUP).toContain('ref={listRef}');
    expect(GROUP).toContain('edges.canScrollUp && styles.fadeTop');
    expect(GROUP).toContain('edges.canScrollDown && styles.fadeBottom');
    expect(ruleOf(GROUP_CSS, '.list')).not.toContain('mask-image');
    expect(ruleOf(GROUP_CSS, '.fadeTop')).toMatch(/var\(--dsw-alias-label-primary\) var\(--wb-len-24\)/);
    expect(ruleOf(GROUP_CSS, '.fadeBottom')).toMatch(/calc\(100% - var\(--wb-len-24\)\)/);
    const both = ruleOf(GROUP_CSS, '.fadeTop.fadeBottom');
    expect(both).toContain('transparent 0');
    expect(both).toContain('transparent 100%');
  });

  it('★ 搜索时最近分组仍显示；从最近打开会收起搜索；折叠 rail 不渲染', () => {
    expect(SIDEBAR).toContain('openSession={search.openResult}');
    expect(SIDEBAR).not.toContain('collapsed ? <RecentGroup');
  });

  it('★ 工作区选择器并入工作区行托管，仍在会话列表上面', () => {
    const header = SIDEBAR.indexOf('<WorkspaceSection');
    const switcher = SIDEBAR.indexOf('<ProjectSwitcher');
    const region = SIDEBAR.indexOf('className="wb-regionArea"');
    expect(header).toBeGreaterThan(-1);
    expect(switcher).toBeGreaterThan(header);
    expect(switcher).toBeLessThan(region);
    expect(SIDEBAR).toContain('switcher={(');
  });
});

describe('最近行只隐藏置顶：归档快捷钮、⋯ 与官方会话菜单保留', () => {
  it('★ 最近行传 showPin=false：图钉不显示，置顶快捷钮用 CSS 按官方图标标记隐藏，其余行操作照常渲染', () => {
    expect(GROUP).toContain('showPin={false}');
    expect(GROUP).not.toContain('actions={false}');
    expect(LIST).not.toContain('showPin={false}');
    expect(GROUP).toContain('useSessionMenuOpener');
    expect(GROUP).toContain("RECENT_MENU_OPENER_PREFIX = 'wb-recent:'");
    expect(GROUP).toContain('menuOpener=');
    expect(GROUP).toContain('entry.row.id');
    expect(GROUP).toContain('focusRecentMenu');
    expect(GROUP).toContain('recentMenuOpen && styles.recentMenuOpen');
    expect(GROUP_CSS).toContain("body:has(.recentMenuOpen) [role='menu'][data-context-menu]");
    expect(GROUP_CSS).toContain("div:has(> button[role='menuitem']");
    expect(GROUP_CSS).toContain("svg[data-icon^='dsw-icon-pin-']");
    expect(ROW).toContain('readonly showPin?: boolean;');
    expect(ROW).toContain('readonly menuOpener?: string | undefined;');
    expect(ROW).toContain('showPin = true');
    expect(ROW).toContain('{showPin && node.pinned ? (');
    expect(ROW).toContain('!showPin && styles.hidePin');
    expect(ROW).toContain("renderSlot('sidebar.workspaces.session.row.action', owner)");
    expect(ROW).not.toContain("only: 'archive'");
    expect(ROW).toContain('...menuTrigger.getTriggerProps(node.blank ? undefined : menuTarget, {');
    expect(ROW).toContain('}, opener)}');
    expect(ROW).toContain("renderFactorySlot('contextMenu.button'");
    expect(ROW).toContain("copyText={node.blank || node.title === '' ? undefined : node.title}");
    expect(ROW).not.toContain('blockNativeContextMenu');
    expect(ROW_CSS).toContain('.hidePin');
    expect(ROW_CSS).toContain("[data-plugin='@deepseek-ai/dsh-client-ui-workspace']");
    expect(ROW_CSS).toContain("button:has(> svg[data-icon^='dsw-icon-pin-'])");
  });
});
