import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const RIGHTBAR = read('shell/Rightbar.tsx');
const CSS = read('shell/Rightbar.module.css');

describe('macOS 小屏全屏右栏：给红绿灯让位、顶部能拖窗', () => {
  it('★★ 全屏右栏的标签条在 macOS 让出红绿灯（88px），原生全屏收回 10px', () => {
    expect(CSS).toContain(":global(html[data-platform='darwin']) .panel[data-fullscreen] .tabStrip");
    expect(CSS).toContain('padding-left: calc(var(--wb-len-72) + var(--wb-len-16));');
    expect(CSS).toContain(":global(html[data-platform='darwin'][data-fullscreen]) .panel[data-fullscreen] .tabStrip");
  });

  it('★ 面板头是窗口拖拽区（全屏时对话头被盖住，仍能拖动窗口）', () => {
    expect(RIGHTBAR).toContain('className="wb-panelHeader" data-window-drag');
    expect(RIGHTBAR).toContain('className={`wb-tabStrip ${styles.tabStrip}`}');
  });

  it('★ 窄栏（≤420）骨架座位与详情共用 12px 内边距', () => {
    expect(CSS).toMatch(/@container \(max-width: 420px\) \{[^}]*\.longTaskSeat \{[^}]*padding-inline: var\(--wb-len-12\)/);
  });
});
