import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const CSS = read('MarketPage.module.css');
const PANEL = read('panel.tsx');

describe('macOS 桌面：市场页头部不留顶带、整块可拖窗', () => {
  it('★ 页头与详情页头保持 28，不再叠加窗口顶带留白', () => {
    expect(CSS).toMatch(/\.marketPageHead\s*\{[^}]*padding-top:\s*var\(--wb-len-28\)/);
    expect(CSS).toMatch(/\.marketPage\[data-detail='true'\]\s*\{[^}]*padding-top:\s*var\(--wb-len-28\)/);
    expect(CSS).not.toContain('--dsh-frame-top-clearance');
  });

  it('★★ 市场页整块是窗口拖拽区，滚动内容显式排除', () => {
    expect(PANEL).toContain("className={styles.marketPage} data-detail={detailOpen ? 'true' : 'false'} data-window-drag");
    expect(PANEL.match(/data-window-drag-exclude/g)).toHaveLength(2);
  });

  it('★ 折起左栏时改用左侧安全区让开重开与新建钮，不再靠顶部留白', () => {
    const at = CSS.indexOf(":global(html[data-platform='darwin']) :global([data-sidebar-collapsed]) .marketPage");
    expect(at).toBeGreaterThan(-1);
    const block = CSS.slice(at, CSS.indexOf('}', at));
    expect(block).toContain('padding-left: max(');
    expect(block).toContain('var(--dsh-frame-leading-clearance, 0px)');
    expect(block).not.toContain('padding-top');
  });
});
