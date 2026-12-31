import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scrollEdgesOf } from '@/modules/sessions';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const CSS = read('../../../shared/styles/sidebar-app.css');
const ROW_CSS = read('session/SessionRow.module.css');
const CHROME_CSS = read('session/SessionRowChrome.module.css');

function ruleOf(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  return source.slice(start, source.indexOf('}', start));
}

describe('会话行的样式跟 dsh 官方那一行一致', () => {
  it('★ 槽位尺寸与 dsh 官方 Rows.module.css 里那条 slot 一致（16×20，行高 32）', () => {
    const slot = ruleOf(CHROME_CSS, '.leading');

    expect(slot).toMatch(/width:\s*var\(--wb-len-16\)/);
    expect(slot).toMatch(/height:\s*var\(--wb-len-20\)/);
  });

  it('★ 悬停卡里的文字颜色走静态中性色', () => {
    expect(ruleOf(CHROME_CSS, '.hoverTitle')).toContain('--dsw-static-neutral-bluish-00');
    expect(ruleOf(CHROME_CSS, '.hoverTime')).toContain('--dsw-static-neutral-bluish-300');
    expect(ruleOf(CHROME_CSS, '.hoverStatus')).toContain('--dsw-static-neutral-bluish-400');
  });

  it('★ 悬停卡的工作目录长路径可折行', () => {
    expect(ruleOf(CHROME_CSS, '.hoverPath')).toContain('word-break: break-all');
  });

  it('★ 置顶针用说明文字色', () => {
    expect(ruleOf(ROW_CSS, '.pin')).toMatch(/color:\s*var\(--dsw-alias-label-caption\)/);
  });

  it('★ 行内动作排是 dsh 那一排：gap 15', () => {
    expect(ruleOf(ROW_CSS, '.rowActions')).toMatch(/gap:\s*var\(--wb-len-15\)/);
  });

  it('★ 悬停时标题自己爬（dsh 的三条 mask + hover 下 text-overflow: clip）', () => {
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

describe('滚动区两端的淡出：跟 dsh 的 TurnNavigator 同一套 24px mask', () => {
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
