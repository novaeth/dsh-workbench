import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const CSS = read('market-shared.module.css');

describe('macOS 桌面：市场页对齐官方插件页顶部适配', () => {
  it('★ 页头与详情页头默认 28，其它平台不叠加窗口顶带', () => {
    expect(CSS).toMatch(/\.marketPageHead\s*\{[^}]*padding-top:\s*var\(--wb-len-28\)/);
    expect(CSS).toMatch(/\.marketPage\[data-detail='true'\]\s*\{[^}]*padding-top:\s*var\(--wb-len-28\)/);
  });

  it('★★ macOS 页头与详情页头都叠加窗口顶带（28 + clearance），与官方插件页同口径', () => {
    const at = CSS.indexOf(":global(html[data-platform='darwin']) .marketPageHead");
    expect(at).toBeGreaterThan(-1);
    const block = CSS.slice(at, CSS.indexOf('}', at));
    expect(block).toContain(".marketPage[data-detail='true']");
    expect(block).toContain('padding-top: calc(var(--wb-len-28) + var(--dsh-frame-top-clearance, 0px))');
    expect(block).not.toContain('leading-clearance');
    expect(block).not.toContain('data-windows-titlebar');
  });

});
