import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const CSS = read('MarketPage.module.css');

describe('macOS 桌面折起左栏：页头让出窗口顶带', () => {
  it('★ 展开态与其它平台仍是原来的 28', () => {
    expect(CSS).toMatch(/\.marketPageHead\s*\{[^}]*padding-top:\s*var\(--wb-len-28\)/);
    expect(CSS).toMatch(/\.marketPage\[data-detail='true'\]\s*\{[^}]*padding-top:\s*var\(--wb-len-28\)/);
  });

  it('★ 折起时页头与详情页头都让出顶带 + 8px 安全区', () => {
    const at = CSS.indexOf(":global(html[data-platform='darwin']) :global([data-sidebar-collapsed])");
    expect(at).toBeGreaterThan(-1);
    const block = CSS.slice(at, CSS.indexOf('}', at));
    expect(block).toContain('.marketPageHead');
    expect(block).toContain(".marketPage[data-detail='true']");
    expect(block).toContain('max(var(--wb-len-28), calc(var(--dsh-frame-top-clearance, 0px) + var(--wb-len-8)))');
  });

  it('★ 只在 darwin 折起态生效，别的平台读不到这条', () => {
    const rules = CSS.split('\n\n').filter((rule) => rule.includes('--dsh-frame-top-clearance'));
    expect(rules).toHaveLength(1);
    expect(rules[0]).not.toContain('data-windows-titlebar');
  });
});
