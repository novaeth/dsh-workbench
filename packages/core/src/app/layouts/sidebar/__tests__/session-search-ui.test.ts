import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const SIDEBAR = read('Sidebar.tsx');
const SIDEBAR_SEARCH = read('session/use-sidebar-search.ts');
const LIST = read('session/SessionList.tsx');
const SCROLL = read('session/scroll-active-row.ts');
const SEARCH = read('session/SessionSearch.tsx');
const SEARCH_HOOK = read('session/use-session-search.ts');
const SEARCH_CSS = read('session/SessionSearch.module.css');

describe('会话搜索：照 dsh 官方的搜索框，只搜当前工作区的会话', () => {
  it('★ 搜索框照官方：常驻输入框、展开动画、Esc 收起、叉号常显且点它清空', () => {
    expect(SEARCH_CSS).toContain('transition:');
    expect(SEARCH_CSS).toContain('max-width: var(--wb-len-28)');
    expect(SEARCH).toContain("placeholder={t('session.search.placeholder')}");
    expect(SEARCH).toContain("aria-label={t('session.search.clear')}");
    expect(SEARCH).toContain("event.key !== 'Escape'");
    expect(SEARCH).toContain('aria-expanded={open}');
    expect(SEARCH).toContain("<Tip label={t('session.search.label')} disabled={open}>");
    expect(SEARCH).toContain('{open ? (');
    expect(SEARCH_CSS).toContain('width: var(--wb-len-24)');
    expect(SEARCH_CSS).toContain('.clear:hover');
    expect(SEARCH_CSS).toMatch(/background: var\(--dsw-alias-interactive-bg-hover\)/);
  });

  it('★ 查询状态归左栏：切换工作区时收起并清空搜索', () => {
    expect(SIDEBAR_SEARCH).toContain('const [query, setQuery] = useState');
    expect(SIDEBAR).not.toContain('currentProjectId');
    expect(SIDEBAR).toContain('query={search.query}');
    expect(SIDEBAR).toContain('searchSessions={props.searchSessions}');
    const start = SIDEBAR.indexOf('const pickProject = (workspaceId: string) => {');
    const block = SIDEBAR.slice(start, SIDEBAR.indexOf('\n  };', start));
    expect(block).toContain('input.search.onClose();');
  });

  it('★ 内容搜索按官方的节奏：250ms 防抖 + 取消上一次请求', () => {
    expect(SEARCH_HOOK).toContain('const SEARCH_DEBOUNCE_MS = 250');
    expect(SEARCH_HOOK).toContain('window.setTimeout');
    expect(SEARCH_HOOK).toContain('controller.abort()');
    expect(SEARCH_HOOK).toContain('searchSessions(normalizedQuery, controller.signal)');
  });

  it('★ 等结果时摆骨架行（没有本地命中两条、已有命中一条），照官方的 role="status"', () => {
    expect(LIST).toContain('<SessionSearchSkeleton rows={search.hits.hits.length === 0 ? 2 : 1} />');
    expect(LIST).toContain("aria-label={t('session.search.pending')}");
  });

  it('★ 搜索时直接平铺命中行并复用 SessionRow：当前工作区、带摘要，不再套水位、也不出「展开其余」那一行', () => {
    expect(LIST).toContain('const shownRows = search.searching ? search.rows : watermark.visible.rows');
    expect(LIST).toContain("import { SessionRow } from './SessionRow'");
    expect(LIST).not.toContain('SessionSearchResult');
    expect(LIST).toContain('<SessionRow');
    expect(LIST).not.toContain('workspace={hit.workspace}');
    expect(LIST).toContain(') : watermark.expandedAll || watermark.visible.hiddenCount > 0 ? (');
  });

  it('★ 搜索候选只取当前工作区；摘要作为 SessionRow 的 meta，不再写工作区名', () => {
    expect(SEARCH_HOOK).toContain("workspaceId === undefined ? [] : workspaces.filter((workspace) => workspace.workspaceId === workspaceId)");
    expect(LIST).toContain('meta={hit.snippet === undefined || hit.snippet === \'\' ? undefined : hit.snippet}');
    expect(LIST).toContain('openSession={onOpenSearchResult}');
  });

  it('★ 从搜索结果打开会话后，列表恢复时把当前会话滚进视野', () => {
    expect(LIST).toContain("if (search.searching) return;");
    expect(LIST).toContain("import { scrollActiveRowIntoView } from './scroll-active-row'");
    expect(LIST).toContain('scrollActiveRowIntoView(listRef.current)');
    expect(SCROLL).toContain("list.querySelector<HTMLElement>('[role=\"treeitem\"][aria-selected=\"true\"]')");
    expect(SCROLL).toContain("active?.scrollIntoView({ block: 'nearest', inline: 'nearest' })");
    expect(LIST).toContain('[currentId, search.searching, workspaceId]');
  });

  it('★ 进入搜索或改查询时滚动位置回到顶部', () => {
    expect(LIST).toContain('if (!search.searching) return;');
    expect(LIST).toContain('element.scrollTop = 0;');
    expect(LIST).toContain('[search.searching, query]');
  });
});
