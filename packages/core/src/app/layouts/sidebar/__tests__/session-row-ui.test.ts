import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scrollEdgesOf } from '@/modules/sessions';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const VIEW = `${read('session/SessionList.tsx')}\n${read('session/SessionRow.tsx')}`;
const SCROLL_EDGES = read('session/use-scroll-edges.ts');
const MARQUEE = read('../../../../../shared/src/components/card/frame/use-text-marquee.ts');
const CSS = read('../../../shared/styles/sidebar-app.css');
const ROW_CSS = read('session/SessionRow.module.css');

function ruleOf(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  return source.slice(start, source.indexOf('}', start));
}

describe('会话列表行的状态点：尺寸跟 dsh 官方那一行一致', () => {
  it('★ 不传 size：dsh 官方那行也没传 —— ongoing 走它 14px 的转圈，实心态才是 10px', () => {
    expect(VIEW).toContain('<StateDot state={primary.state} />');
    expect(VIEW).not.toMatch(/StateDot state=\{primary\.state\}[^/]*size/);
  });

  it('★ 槽位尺寸与 dsh 官方 Rows.module.css 里那条 slot 一致（16×20，行高 32）', () => {
    const slot = ruleOf(ROW_CSS, '.leading');

    expect(slot).toMatch(/width:\s*var\(--wb-len-16\)/);
    expect(slot).toMatch(/height:\s*var\(--wb-len-20\)/);
  });
});

describe('会话行与 dsh 0.2.x 的官方行（ui-workspace / Rows）逐条对齐', () => {
  it('★ 行是树项：role="treeitem" + aria-selected；列表是 role="tree"（dsh 的 SessionNodeItem）', () => {
    expect(VIEW).toContain('role="treeitem"');
    expect(VIEW).toContain('aria-selected={active}');
    expect(VIEW).toContain('role="tree"');
    expect(VIEW).not.toContain('aria-current');
  });

  it('★ 空白会话不给时间与 ⋯，悬停卡里也不给时间（dsh 那三处都是 `!row.blank &&`）', () => {
    expect(VIEW.match(/node\.blank \? null : \(/g)).toHaveLength(4);
    expect(VIEW.match(/className=\{styles\.time\}/g)).toHaveLength(1);
    expect(VIEW.match(/className=\{styles\.rowActions\}/g)).toHaveLength(1);
  });

  it('★ 行尾图标走 dsh 标准席 sidebar.session.row.trailing：时间之后、置顶之前，空会话不渲染', () => {
    expect(VIEW).toContain("renderSlot('sidebar.session.row.trailing', { sessionId: node.id as SessionId })");
    expect(VIEW.indexOf("renderSlot('sidebar.session.row.trailing'")).toBeGreaterThan(VIEW.indexOf('styles.time'));
    expect(VIEW.indexOf("renderSlot('sidebar.session.row.trailing'")).toBeLessThan(VIEW.indexOf('styles.pin'));
    expect(ROW_CSS).toContain('.trailing');
  });

  it('★ 整行套 dsh 的 HoverCard：800ms、可复制，悬停槽只在卡里渲染', () => {
    expect(VIEW).toContain('<HoverCard');
    expect(VIEW).toContain('openDelayMs={800}');
    expect(VIEW).toContain("copyLabel={t('session.copy')}");
    expect(VIEW).toContain("copiedLabel={t('hover.copied')}");
    expect(VIEW).toContain("renderSlot('sidebar.session.row.hover', { sessionId: node.id as SessionId })");
    expect(VIEW).toContain('relativeTimeAgo(node.updatedAt, t)');
  });

  it('★ 悬停卡里是各行自己的状态行：StateDot + 那句完整的话', () => {
    expect(VIEW).toContain('className={styles.hoverStatus}');
    expect(ruleOf(ROW_CSS, '.hoverTitle')).toContain('--dsw-static-neutral-bluish-00');
    expect(ruleOf(ROW_CSS, '.hoverTime')).toContain('--dsw-static-neutral-bluish-300');
    expect(ruleOf(ROW_CSS, '.hoverStatus')).toContain('--dsw-static-neutral-bluish-400');
  });

  it('★ 悬停卡补工作目录（官方 SessionHoverContent 的 cwd 行），在时间之前', () => {
    expect(VIEW).toContain("node.cwd === undefined || node.cwd === '' ? null : (");
    expect(VIEW).toContain('className={styles.hoverPath}>{node.cwd}</div>');
    expect(VIEW.indexOf('styles.hoverPath')).toBeLessThan(VIEW.indexOf('styles.hoverTime'));
    expect(ruleOf(ROW_CSS, '.hoverPath')).toContain('word-break: break-all');
  });

  it('★ 等交互时尾格换成人话「待审批」，且那一格 aria-hidden（播报交给状态点）', () => {
    expect(VIEW).toContain('{trailing ?? relativeTimeCompact(node.updatedAt, t)}');
    expect(VIEW).toMatch(/aria-hidden=\{trailing === undefined \? undefined : true\}/);
  });

  it('★ 置顶排在时间之后，且是实心针（dsh：time → PinnedIndicator，IconPinFillRegular 14）', () => {
    expect(VIEW.indexOf('styles.time')).toBeGreaterThan(-1);
    expect(VIEW.indexOf('styles.time')).toBeLessThan(VIEW.indexOf('styles.pin'));
    expect(VIEW).toContain('<IconPinFillRegular size={14} />');
    expect(VIEW).not.toContain('IconPinOutlineRegular');
    expect(ruleOf(ROW_CSS, '.pin')).toMatch(/color:\s*var\(--dsw-alias-label-caption\)/);
  });

  it('★ 行内动作排是 dsh 那一排：gap 15、⋯ 改走官方 contextMenu.button 工厂（size row）', () => {
    expect(ruleOf(ROW_CSS, '.rowActions')).toMatch(/gap:\s*var\(--wb-len-15\)/);
    expect(VIEW).toContain("renderFactorySlot('contextMenu.button', {");
    expect(VIEW).toContain("size: 'row'");
    expect(VIEW).toContain("label: t('session.actions', { name: label })");
    expect(VIEW).not.toContain('IconEllipsisOutlineRegular');
    expect(VIEW).not.toContain('styles.actionButton');
  });

  it('★ 悬停时标题自己爬（dsh 的三条 mask + hover 下 text-overflow: clip）', () => {
    expect(VIEW).toContain('useTextMarquee(() => titleRef.current)');
    expect(MARQUEE).toContain('requestAnimationFrame');
    expect(MARQUEE).toContain("title.scrollTo({ left, behavior: 'instant' })");
    expect(MARQUEE).toContain('prefers-reduced-motion: reduce');
    expect(ROW_CSS).toContain('.title[data-scrolled] {');
    expect(ROW_CSS).toContain('.title[data-clipped] {');
    expect(ROW_CSS).toContain('.title[data-scrolled][data-clipped] {');
    expect(ROW_CSS).toMatch(
      /@media \(hover: hover\) \{\s*\.row:hover \.title,[\s\S]*?text-overflow: clip;/,
    );
  });

  it('★ 行仍然不被压缩：flex 列里的每一项（HoverCard 的壳）都是 flex: none', () => {
    expect(ruleOf(CSS, '.wb-sessions > *')).toMatch(/flex:\s*none/);
    expect(ruleOf(ROW_CSS, '.row')).toMatch(/flex:\s*none/);
  });
});

describe('会话行的「更多」：交给 dsh 的共享上下文菜单，自己不再开 Menu', () => {
  it('★ ⋯ 交给官方 contextMenu.button 工厂：只给目标、标签、尺寸与 opener，开合由 dsh 处理', () => {
    expect(VIEW).not.toContain('<Menu');
    expect(VIEW).toContain("renderFactorySlot('contextMenu.button', {");
    expect(VIEW).toContain('target: menuTarget,');
    expect(VIEW).toContain("label: t('session.actions', { name: label }),");
    expect(VIEW).toContain("size: 'row',");
    expect(VIEW).toContain('opener,');
    expect(VIEW).not.toContain('openSessionMenu(');
    expect(VIEW).not.toContain('event.currentTarget.getBoundingClientRect()');
    expect(VIEW).not.toContain('data-context-menu-trigger=""');
  });

  it('★ 开合态取自 dsh 的在场目标（useSessionMenuTarget），行仍挂 menuOpen', () => {
    expect(VIEW).toContain('useSessionMenuTarget(');
    expect(VIEW).toContain("target?.kind === 'session' && target.value.sessionId === node.id");
    expect(VIEW).toContain('menuOpen && styles.menuOpen');
    expect(VIEW).toContain('disabled={menuOpen}');
  });

  it('★ 行级手势也跟官方一样铺 getTriggerProps：右键 / Shift+F10 开同一把菜单，Enter/Space 开会话', () => {
    expect(VIEW).toContain('const menuTrigger = useContextMenu()');
    expect(VIEW).toContain('const ownMenuOpener = useId();');
    expect(VIEW).toContain('const opener = menuOpener ?? ownMenuOpener;');
    expect(VIEW).toContain('...menuTrigger.getTriggerProps(node.blank ? undefined : menuTarget, {');
    expect(VIEW).toContain('}, opener)}');
    expect(VIEW).toContain("event.key !== 'Enter' && event.key !== ' '");
    expect(VIEW).toContain('tabIndex={0}');
  });
});

describe('滚动区两端的淡出：跟 dsh 的 TurnNavigator 同一套 24px mask', () => {
  it('★ 两端状态由滚动量算（scrollEdgesOf），挂在**滚动容器自己**的类上', () => {
    expect(SCROLL_EDGES).toContain('scrollEdgesOf');
    expect(VIEW).toContain('const edges = useScrollEdges(listRef, search.searching ? searchRows : shownRows)');
    expect(VIEW).toContain("edges.canScrollUp && 'wb-fadeTop'");
    expect(VIEW).toContain("edges.canScrollDown && 'wb-fadeBottom'");
    expect(VIEW).toContain('ref={listRef}');
  });

  it('★ 滚动、容器尺寸、行数变化都要重算（否则到头了还挂着一层淡出）', () => {
    expect(SCROLL_EDGES).toContain("element.addEventListener('scroll', sync, { passive: true })");
    expect(SCROLL_EDGES).toContain('new ResizeObserver(sync)');
    expect(SCROLL_EDGES).toContain('}, [list, rows]);');
  });

  it('★ mask 三条齐（只上 / 只下 / 两端都有），淡出宽度 24px，不透明端用 --wb-static-mask-opaque', () => {
    const top = ruleOf(CSS, '.wb-sessions.wb-fadeTop');
    const bottom = ruleOf(CSS, '.wb-sessions.wb-fadeBottom');
    const both = ruleOf(CSS, '.wb-sessions.wb-fadeTop.wb-fadeBottom');

    expect(top).toContain('transparent 0');
    expect(top).toMatch(/var\(--wb-static-mask-opaque\) var\(--wb-len-24\)/);
    expect(bottom).toContain('transparent 100%');
    expect(bottom).toMatch(/calc\(100% - var\(--wb-len-24\)\)/);
    expect(both).toContain('transparent 0');
    expect(both).toContain('transparent 100%');
    expect(both).toMatch(/var\(--wb-static-mask-opaque\) var\(--wb-len-24\)/);
    expect(both).toMatch(/var\(--wb-static-mask-opaque\) calc\(100% - var\(--wb-len-24\)\)/);
  });

  it('★ 两端都没得滚时列表上没有 mask 类（内容短于视口 = 一点淡出都不该有）', () => {
    expect(ruleOf(CSS, '.wb-sessions')).not.toContain('mask-image');
    expect(scrollEdgesOf({ scrollTop: 0, scrollHeight: 200, clientHeight: 300 })).toEqual({
      canScrollUp: false,
      canScrollDown: false,
    });
  });
});
