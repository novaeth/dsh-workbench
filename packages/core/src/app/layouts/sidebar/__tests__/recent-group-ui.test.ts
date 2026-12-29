import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en, zh } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const GROUP_CSS = read('recent/RecentGroup.module.css');
const ROW_CSS = read('session/SessionRow.module.css');

function ruleOf(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  return source.slice(start, source.indexOf('}', start));
}

describe('最近分组的样式口径', () => {
  it('★ 两行变体：行高固定、工作区名过长省略', () => {
    expect(ROW_CSS).toContain('.rowMeta');
    expect(ROW_CSS).toContain('height: var(--wb-len-44)');
    expect(ROW_CSS).toContain('.meta');
    expect(ROW_CSS).toContain('text-overflow: ellipsis');
    expect(ROW_CSS).not.toMatch(/\.meta[^{]*\{[^}]*display:\s*none/);
  });

  it('★ 分组自己的样式没有字面色值，标题钮不自画悬停与轮廓', () => {
    expect(GROUP_CSS).toContain('.group');
    expect(GROUP_CSS).toContain('.head');
    expect(GROUP_CSS).toContain('var(--dsw-alias-label-tertiary)');
    expect(GROUP_CSS).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(GROUP_CSS).not.toContain('.head:hover');
    expect(GROUP_CSS).not.toContain('outline-offset');
  });

  it('★ 折叠态标题箭头旋转', () => {
    expect(GROUP_CSS).toContain("aria-expanded='false'");
    expect(GROUP_CSS).toContain('rotate(-90deg)');
  });

  it('★ 高度固定为三条两行行高加一行加载更多；加载更多只在列表内部滚动，不改变分组高度', () => {
    const list = ruleOf(GROUP_CSS, '.list');
    expect(list).toContain('box-sizing: border-box');
    expect(list).toContain('height: calc(var(--wb-len-132) + var(--wb-len-6) + var(--wb-len-28) + var(--wb-len-1))');
    expect(list).toContain('overflow-y: auto');
    expect(list).toContain('padding-bottom: var(--wb-len-1)');
    expect(list).not.toContain('max-height');
  });

  it('★ 滚动区两端淡出与会话列表同一套：24px mask，没得滚时不挂 mask', () => {
    expect(ruleOf(GROUP_CSS, '.list')).not.toContain('mask-image');
    expect(ruleOf(GROUP_CSS, '.fadeTop')).toMatch(/var\(--dsw-alias-label-primary\) var\(--wb-len-24\)/);
    expect(ruleOf(GROUP_CSS, '.fadeBottom')).toMatch(/calc\(100% - var\(--wb-len-24\)\)/);
    const both = ruleOf(GROUP_CSS, '.fadeTop.fadeBottom');
    expect(both).toContain('transparent 0');
    expect(both).toContain('transparent 100%');
  });

  it('★ 最近行只隐藏置顶：置顶图钉按官方图标标记隐藏', () => {
    expect(GROUP_CSS).toContain("body:has(.recentMenuOpen) [role='menu'][data-context-menu]");
    expect(GROUP_CSS).toContain("div:has(> button[role='menuitem']");
    expect(GROUP_CSS).toContain("svg[data-icon^='dsw-icon-pin-']");
    expect(ROW_CSS).toContain('.hidePin');
    expect(ROW_CSS).toContain("[data-plugin='@deepseek-ai/dsh-client-ui-workspace']");
    expect(ROW_CSS).toContain("button:has(> svg[data-icon^='dsw-icon-pin-'])");
  });
});

describe('最近分组的文案键', () => {
  it('★ 组件与设置项引用的键在中英词表里都有，不锁句子', () => {
    for (const key of [
      'recent.title',
      'recent.list.label',
      'recent.expand',
      'recent.collapse',
      'recent.loadMore',
      'recent.limit.nav',
      'recent.limit.lead',
      'recent.limit.label',
    ]) {
      expect(key in zh).toBe(true);
      expect(key in en).toBe(true);
    }
  });
});
