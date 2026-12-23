import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const RIGHTBAR = read('shell/Rightbar.tsx');
const CSS = read('shell/Rightbar.module.css');

describe('macOS 小屏全屏右栏：给红绿灯让位、顶部能拖窗', () => {
  it('★★ macOS 全屏右栏头部 48px：标签条上下各 10px 垂直居中，横向让出 88px', () => {
    expect(CSS).toMatch(/html\[data-platform='darwin'\]\) \.panel\[data-fullscreen\] \.panelHeader \{[^}]*height: var\(--wb-len-48\)/);
    expect(CSS).toMatch(/html\[data-platform='darwin'\]\) \.panel\[data-fullscreen\] \.tabStrip \{[^}]*height: var\(--wb-len-48\)[^}]*padding-top: var\(--wb-len-10\)[^}]*padding-bottom: var\(--wb-len-10\)[^}]*padding-left: calc\(var\(--wb-len-72\) \+ var\(--wb-len-16\)\)/);
    expect(CSS).toContain(":global(html[data-platform='darwin'][data-fullscreen]) .panel[data-fullscreen] .panelHeader");
    expect(CSS).toMatch(/\[data-fullscreen\]\) \.panel\[data-fullscreen\] \.panelHeader \{[^}]*height: var\(--wb-len-38\)/);
    expect(CSS).toMatch(/\[data-fullscreen\]\) \.panel\[data-fullscreen\] \.tabStrip \{[^}]*height: var\(--wb-len-38\)[^}]*padding-top: var\(--wb-len-5\)[^}]*padding-bottom: var\(--wb-len-5\)[^}]*padding-left: var\(--wb-len-10\)/);
  });

  it('★ 面板头是窗口拖拽区（全屏时对话头被盖住，仍能拖动窗口）', () => {
    expect(RIGHTBAR).toContain('className={`wb-panelHeader ${styles.panelHeader}`} data-window-drag');
    expect(RIGHTBAR).toContain('className={`wb-tabStrip ${styles.tabStrip}`}');
  });

  it('★ 窄栏（≤420）骨架座位与详情共用 12px 内边距', () => {
    expect(CSS).toMatch(/@container \(max-width: 420px\) \{[^}]*\.longTaskSeat \{[^}]*padding-inline: var\(--wb-len-12\)/);
  });
});
