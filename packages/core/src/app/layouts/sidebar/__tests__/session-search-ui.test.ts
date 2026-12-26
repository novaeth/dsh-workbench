import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const SIDEBAR = read('Sidebar.tsx');
const SIDEBAR_SEARCH = read('search/use-sidebar-search.ts');
const LIST = read('session/SessionList.tsx');
const RESULTS = read('search/SessionSearchResults.tsx');
const SCROLL = read('session/scroll-active-row.ts');
const SEARCH = read('search/SessionSearch.tsx');
const SEARCH_HOOK = read('search/use-session-search.ts');
const SEARCH_CSS = read('search/SessionSearch.module.css');
const SECTION = read('workspace/WorkspaceSection.tsx');
const RESULT = read('search/SessionSearchResult.tsx');
const RESULT_CSS = read('search/SessionSearchResult.module.css');
const CLIENT = read('../../client.tsx');

describe('会话搜索：照 dsh 官方的搜索框，只搜当前工作区的会话', () => {
  it('★ 搜索框：常驻输入框、展开动画、Esc 收起、叉号常显且点它清空；提示带官方键位', () => {
    expect(SEARCH_CSS).toContain('transition:');
    expect(SEARCH_CSS).toContain('max-width: var(--wb-len-28)');
    expect(SEARCH).toContain("placeholder={t('session.search.placeholder')}");
    expect(SEARCH).toContain("aria-label={t('session.search.clear')}");
    expect(SEARCH).toContain("event.key !== 'Escape'");
    expect(SEARCH).toContain('aria-expanded={open}');
    expect(SEARCH).toContain("aria-keyshortcuts={shortcut?.aria}");
    expect(SEARCH).toContain("<Tip label={t('session.search.label')} shortcutKeys={shortcut?.keys} disabled={open}>");
    expect(SEARCH).toContain('{open ? (');
    expect(SEARCH_CSS).toContain('width: var(--wb-len-24)');
    expect(SEARCH_CSS).toContain('.clear:hover');
    expect(SEARCH_CSS).toMatch(/background: var\(--dsw-alias-interactive-bg-hover\)/);
  });

  it('★ 查询清洗：去 NUL、按 UTF-16 截断、不拆代理对', () => {
    expect(SEARCH).toContain('onChange(sanitizeSearchQuery(event.target.value))');
    expect(SEARCH).toContain('maxLength={SEARCH_QUERY_MAX_CODE_UNITS}');
  });

  it('★ 点外部：失焦；有查询保留结果，空查询才收起（官方 click capture 语义）', () => {
    expect(SEARCH).toContain("document.addEventListener('click', onClick, true)");
    expect(SEARCH).toContain('input.current?.blur()');
    expect(SEARCH).toContain("if (query !== '') return;");
    expect(SEARCH).toContain('onClose();');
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

  it('★ 内容搜索按官方节奏：150ms 防抖、流式帧、archived exclude、官方退避重试与分页参数', () => {
    expect(SEARCH_HOOK).toContain('const SEARCH_DEBOUNCE_MS = 150');
    expect(SEARCH_HOOK).toContain('const SEARCH_RETRY_MS = 2000');
    expect(SEARCH_HOOK).toContain('const SEARCH_RETRY_MAX_MS = 30000');
    expect(SEARCH_HOOK).toContain('controller.abort()');
    expect(SEARCH_HOOK).toContain("archived: 'exclude'");
    expect(SEARCH_HOOK).toContain('...(seen === undefined ? {} : { expanded: true, seen })');
    expect(SEARCH_HOOK).toContain('...(refresh || expanded ? { continuation: true } : {})');
    expect(SEARCH_HOOK).toContain("if (frame.type === 'matches')");
    expect(SEARCH_HOOK).toContain("frame.progress.state !== 'indexing'");
    expect(SEARCH_HOOK).toContain('schedule(true, retry.delay)');
    expect(SEARCH_HOOK).toContain('Math.min(retry.delay * 2, retry.max)');
  });

  it('★ 客户端适配层把请求原样转给官方 searchStream（只做 SessionId 收窄）', () => {
    expect(CLIENT).toContain('return sessions.searchStream(');
    expect(CLIENT).toContain('request.query');
    expect(CLIENT).toContain('request.archived');
    expect(CLIENT).toContain('request.expanded');
    expect(CLIENT).toContain('request.continuation');
    expect(CLIENT).toContain('seen: request.seen as readonly SessionId[]');
  });

  it('★ 搜索候选只取当前工作区，结果按工作区过滤后的命中合并', () => {
    expect(SEARCH_HOOK).toContain('workspaceId === undefined');
    expect(SEARCH_HOOK).toContain('workspaces.filter((workspace) => workspace.workspaceId === workspaceId)');
    expect(SEARCH_HOOK).toContain('sessionSearchHits({');
    expect(LIST).toContain("import { SessionSearchResults } from '../search/SessionSearchResults'");
    expect(LIST).toContain('<SessionSearchResults');
    expect(RESULTS).toContain("import { SessionSearchResult } from './SessionSearchResult'");
    expect(RESULTS).toContain('<SessionSearchResult');
    expect(RESULTS).toContain('query={search.query}');
    expect(RESULTS).toContain('onOpen={onOpen}');
  });

  it('★ 搜索结果行：键盘可聚焦打开、悬停卡复用、逐段高亮、两行摘要', () => {
    expect(RESULT).toContain('role="treeitem"');
    expect(RESULT).toContain('tabIndex={0}');
    expect(RESULT).toContain("event.key !== 'Enter' && event.key !== ' '");
    expect(RESULT).toContain('<SessionHoverContent');
    expect(RESULT).toContain("openDelayMs={800}");
    expect(RESULT).toContain("copyLabel={t('session.copy')}");
    expect(RESULT).toContain('markedSegments(hit.title, query)');
    expect(RESULT).toContain('snippetSegments(hit.snippet, hit.highlights ?? [], hit.field)');
    expect(RESULT).toContain("hit.field === 'title'");
    expect(RESULT).toContain('<mark key={index} className={styles.mark}>');
    expect(RESULT_CSS).toContain('-webkit-line-clamp: 2');
    expect(RESULT_CSS).toContain('line-clamp: 2');
    expect(RESULT_CSS).toContain('word-break: break-all');
    expect(RESULT_CSS).toContain('--dsw-alias-interactive-bg-hover');
    expect(RESULT_CSS).toMatch(/color-mix\([\s\S]*--dsw-alias-state-warn-secondary/);
  });

  it('★ 搜索态保留最近组，只替换当前工作区的会话列表', () => {
    expect(SIDEBAR).toContain('<RecentGroup');
    expect(SIDEBAR).not.toContain('search.open ? null : <RecentGroup');
    expect(LIST).toContain('const shownRows = watermark.visible.rows;');
    expect(LIST).toContain('search.searching ? (');
  });

  it('★ 收起态 rail 有搜索入口并展开左栏；搜索展开时头部动作槽让位', () => {
    expect(SIDEBAR).toContain('searchShortcut');
    expect(SIDEBAR).toContain('onRailSearch={() => {');
    expect(SIDEBAR).toContain('search.onOpen();');
    expect(SECTION).toContain("aria-label={t('session.search.label')}");
    expect(SECTION).toContain('aria-keyshortcuts={searchShortcut?.aria}');
    expect(SECTION).toContain("shortcut={searchShortcut}");
    expect(SECTION).toContain("search.open ? null : renderSlot('sidebar.workspaces.header.action'");
  });

  it('★ 骨架 / 更多 / 不可用与空态：照官方 searchResults 分支', () => {
    expect(RESULTS).toContain('search.skeleton ? (');
    expect(RESULTS).toContain('search.more ? (');
    expect(RESULTS).toContain("aria-label={t('session.search.more')}");
    expect(RESULTS).toContain('onClick={search.showMore}');
    expect(RESULTS).toContain('<SessionSearchSkeleton rows={hits.length === 0 ? 2 : 1} />');
    expect(RESULTS).toContain("aria-label={t('session.search.pending')}");
    expect(RESULTS).toContain("t('session.search.unavailable')");
    expect(RESULTS).toContain("t('session.search.empty')");
    expect(LIST).not.toContain('session.search.hasMore');
    expect(RESULTS).not.toContain('session.search.hasMore');
    expect(SEARCH_HOOK).toContain('const skeleton = loading || indexing || hits.hasMore');
    expect(SEARCH_HOOK).toContain('const more = !loading && hits.hasMore');
  });

  it('★ 滚到底自动加载下一页；焦点在「更多」按钮上时不自动触发', () => {
    expect(RESULTS).toContain("element.addEventListener('scroll', reachBottom, { passive: true })");
    expect(RESULTS).toContain('element.ownerDocument.activeElement === moreRef.current');
    expect(RESULTS).toContain('showMore();');
    expect(SEARCH_HOOK).toContain('const SEARCH_AUTO_PAGES = 3');
  });

  it('★ 从搜索结果打开会话后，列表恢复时把当前会话滚进视野', () => {
    expect(LIST).toContain("if (search.searching) return;");
    expect(LIST).toContain("import { scrollActiveRowIntoView } from './scroll-active-row'");
    expect(LIST).toContain('scrollActiveRowIntoView(listRef.current)');
    expect(SCROLL).toContain("list.querySelector<HTMLElement>('[role=\"treeitem\"][aria-selected=\"true\"]')");
    expect(SCROLL).toContain("active?.scrollIntoView({ block: 'center', inline: 'nearest' })");
    expect(LIST).toContain('[currentId, search.searching, workspaceId]');
  });

  it('★ 进入搜索或改查询时滚动位置回到顶部', () => {
    expect(LIST).toContain('if (!search.searching) return;');
    expect(LIST).toContain('element.scrollTop = 0;');
    expect(LIST).toContain('[search.searching, query]');
  });
});
