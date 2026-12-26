import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const HEADER = read('header/SidebarHeader.tsx');
const CSS = read('header/SidebarHeader.module.css');

describe('自定义左栏品牌区对齐官方 macOS 适配', () => {
  it('★★ macOS 顶部条 52px 让开红绿灯并放折叠钮，logo 行下移 12px 收进条下', () => {
    expect(CSS).toMatch(/\.topStrip \{[^}]*height: var\(--wb-len-52\)/);
    expect(CSS).toMatch(/\.topStrip \{[^}]*margin: calc\(-1 \* var\(--wb-len-6\)\) calc\(-1 \* var\(--dsh-sidebar-inline-padding\)\) 0/);
    expect(CSS).toMatch(/\.topStrip \{[^}]*padding: 0 var\(--wb-len-12\) var\(--wb-len-2\)/);
    expect(CSS).toMatch(/\.topStrip \+ \.logoRow \{[^}]*margin-top: calc\(-1 \* var\(--wb-len-12\)\)/);
  });

  it('★ 原生全屏时折叠钮回到左侧，普通态右移 4px 与官方同位', () => {
    expect(CSS).toContain(":global(html[data-fullscreen]) .topStrip");
    expect(CSS).toMatch(/\[data-fullscreen\]\) \.topStrip \{[^}]*justify-content: flex-start/);
    expect(CSS).toContain(":global(html[data-platform='darwin']:not([data-fullscreen])) .topStrip [class~='wb-toggle']");
    expect(CSS).toMatch(/\[class~='wb-toggle'\] \{[^}]*transform: translateX\(var\(--wb-len-4\)\)/);
  });

  it('★★ macOS 品牌区与顶部条都是窗口拖拽区，品牌在 macOS 上是 span 不挖掉拖拽面', () => {
    expect(HEADER).toContain('isDarwinDesktop');
    expect(HEADER).toContain('className={styles.topStrip} data-window-drag');
    expect(HEADER).toContain('className={`wb-logoRow ${styles.logoRow}`} data-window-drag');
    expect(HEADER).toMatch(/darwin \? \(\s*<span className="wb-brand">\{identity\}<\/span>/);
    expect(HEADER).toContain('{!darwin ? toggle : null}');
  });
});
