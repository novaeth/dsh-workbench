import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEBUG_FOOTER_ORDER, LONG_TASK_FOOTER_ID, LONG_TASK_FOOTER_ORDER } from '../footer/footer-actions';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const APP_CSS = read('../../../shared/styles/sidebar-app.css');
const CSS = read('footer/LongTaskFooterAction.module.css');

describe('左栏底部长任务入口的登记常量', () => {
  it('★ 挂在调试那条前面，两档顺序固定', () => {
    expect(LONG_TASK_FOOTER_ID).toBe('workbench-long-task');
    expect(LONG_TASK_FOOTER_ORDER).toBeLessThan(DEBUG_FOOTER_ORDER);
  });
});

describe('长任务入口的样式口径', () => {
  it('★ 底部状态行在侧栏外壳里按 footerActions 对齐，入口内还有座位样式', () => {
    expect(APP_CSS).toContain('[class$=_footerActions]');
    expect(CSS).toContain('.seat {');
  });

  it('★ 收起态是一枚任务图标，状态点挂在它的右上角', () => {
    expect(CSS).toMatch(/\.icon\s*\{[^}]*position:\s*relative/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*position:\s*absolute/);
    expect(CSS).toMatch(/\.entry\s*\{[^}]*width:\s*var\(--wb-len-36\)/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*transform:\s*translate\(50%,\s*-50%\)/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*top:\s*var\(--wb-len-3\)/);
    expect(CSS).toMatch(/\.badge\s*\{[^}]*right:\s*var\(--wb-len-2\)/);
  });

  it('★ 运行中用蓝点呼吸，不用小转圈（8px 的 spinner 读不出来）', () => {
    expect(CSS).toMatch(/\.badgeBusy\s*\{[^}]*color:\s*var\(--dsw-alias-state-business-primary\)/);
    expect(CSS).toMatch(/\.badgeBusy::after\s*\{[^}]*inset:\s*20%/);
    expect(CSS).toContain('@keyframes wb-long-task-pulse');
    expect(CSS).toMatch(/prefers-reduced-motion: reduce[\s\S]{0,120}\.badgeBusy\s*\{\s*animation:\s*none/);
  });

  it('★ 顶部筛选 chip 有常态与选中态样式', () => {
    expect(CSS).toContain('.chip {');
    expect(CSS).toContain('.chip[data-active]');
  });

  it('★★ 宽态占满一整格：外壳撑满一行，行高 / 圆角跟底部那几格对齐', () => {
    expect(CSS).toMatch(/\.anchorWide\s*\{[^}]*flex:\s*0 0 100%/);
    expect(CSS).toMatch(/\.entryWide\s*\{[^}]*min-height:\s*var\(--wb-len-36\)/);
    expect(CSS).toMatch(/\.entryWide\s*\{[^}]*border-radius:\s*var\(--dsw-radius-md\)/);
  });

  it('★★ 悬停跟 dsh 左栏一致：用交互底色；组头 sticky 才用菜单底色', () => {
    expect(CSS).toMatch(
      /\.entryWide:hover[\s\S]{0,120}background:\s*var\(--dsw-alias-interactive-bg-hover\)/,
    );
    expect(CSS).toMatch(/\.sectionTitle\s*\{[^}]*display:\s*flex/);
    expect(CSS).not.toMatch(/\.sectionTitle\s*\{[^}]*background:/);
  });

  it('★★ 刚结束不收起来，没有空态块', () => {
    expect(CSS).not.toContain('.empty {');
    expect(CSS).toContain('padding: 0 var(--wb-len-12) 0 var(--wb-len-4);');
  });
});
