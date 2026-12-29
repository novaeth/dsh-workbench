import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const SEARCH_CSS = read('search/SessionSearch.module.css');
const RESULT_CSS = read('search/SessionSearchResult.module.css');

describe('会话搜索的样式口径', () => {
  it('★ 搜索框：展开过渡、收起态宽度与清除钮悬停底色走令牌', () => {
    expect(SEARCH_CSS).toContain('transition:');
    expect(SEARCH_CSS).toContain('max-width: var(--wb-len-28)');
    expect(SEARCH_CSS).toContain('width: var(--wb-len-24)');
    expect(SEARCH_CSS).toContain('.clear:hover');
    expect(SEARCH_CSS).toMatch(/background: var\(--dsw-alias-interactive-bg-hover\)/);
  });

  it('★ 搜索结果行：两行摘要、长串可折行、高亮走状态色', () => {
    expect(RESULT_CSS).toContain('-webkit-line-clamp: 2');
    expect(RESULT_CSS).toContain('line-clamp: 2');
    expect(RESULT_CSS).toContain('word-break: break-all');
    expect(RESULT_CSS).toContain('--dsw-alias-interactive-bg-hover');
    expect(RESULT_CSS).toMatch(/color-mix\([\s\S]*--dsw-alias-state-warn-secondary/);
  });
});
