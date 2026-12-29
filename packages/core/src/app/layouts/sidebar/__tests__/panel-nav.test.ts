import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en, zh } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const CSS = read('panel/PanelNav.module.css');

function rule(selector: string): string {
  const start = CSS.indexOf(`${selector} {`);
  return CSS.slice(start, CSS.indexOf('}', start));
}

describe('面板行的取消固定：文案与样式跟 dsh 官方 sidebar 一致', () => {


  it('★ 文案照 dsh：气泡「从左侧栏取消固定」、可访问名「从侧边栏取消固定{name}」', () => {
    expect(zh['panels.unpinTooltip']).toBe('从左侧栏取消固定');
    expect(zh['panels.unpin']).toBe('从侧边栏取消固定{name}');
    expect(en['panels.unpinTooltip']).toBe('Unpin from left sidebar');
    expect(en['panels.unpin']).toBe('Unpin {name} from sidebar');
  });



  it('★ 行满宽，右侧让出 38 给针（dsh 同数），针绝对定位在行尾', () => {
    expect(rule('.entry > .row')).toMatch(/width:\s*100%/);
    expect(rule('.entry > .row')).toMatch(/padding-right:\s*var\(--wb-len-38\)/);
    expect(rule('.unpin')).toMatch(/position:\s*absolute/);
    expect(rule('.unpin')).toMatch(/right:\s*0/);
    expect(rule('.unpin')).toMatch(/width:\s*var\(--wb-len-28\)/);
  });

  it('★ 状态标签收窄到 15 高、字 10（dsh 的 Tag 默认 19 / 11）', () => {
    expect(rule('.tag.tag')).toMatch(/margin-left:\s*0/);
    expect(rule('.tag.tag')).toMatch(/padding:\s*0 var\(--wb-len-6\)/);
    expect(rule('.tag.tag')).toMatch(/font-size:\s*var\(--wb-font-10\)/);
    expect(rule('.tag.tag')).toMatch(/line-height:\s*var\(--wb-line-15\)/);
  });


  it('★ 悬停在针上也保住行底色，针在悬停 / 键盘聚焦时才出现（dsh 的 hover 媒体查询）', () => {
    expect(CSS).toContain('.entry:hover > .row {');
    expect(CSS).toContain('@media (hover: hover) {');
    expect(CSS).toContain('.entry:hover .unpin,');
    expect(CSS).toContain('.entry:has(:focus-visible) .unpin {');
  });
});
