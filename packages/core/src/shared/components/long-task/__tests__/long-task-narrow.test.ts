import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const DETAIL_CSS = read('LongTaskDetail.module.css');
const TREE_CSS = read('LongTaskStageTree.module.css');

describe('长任务详情：全屏限宽与窄栏收口', () => {
  it('★★ 全屏时头部与步骤树同一列限宽 592（内容 560）居中，分隔线跟着列走', () => {
    expect(DETAIL_CSS).toMatch(/\.head \{[^}]*max-width: calc\(var\(--wb-len-560\) \+ var\(--wb-len-32\)\)/);
    expect(DETAIL_CSS).toMatch(/\.head \{[^}]*margin-inline: auto/);
    expect(DETAIL_CSS).toMatch(/\.head \{[^}]*padding: var\(--wb-len-16\) var\(--wb-len-16\) var\(--wb-len-12\)/);
    expect(TREE_CSS).toMatch(/\.tree \{[^}]*max-width: calc\(var\(--wb-len-560\) \+ var\(--wb-len-32\)\)/);
    expect(TREE_CSS).toMatch(/\.tree \{[^}]*margin-inline: auto/);
    expect(TREE_CSS).toMatch(/\.tree \{[^}]*padding: var\(--wb-len-12\) var\(--wb-len-16\) var\(--wb-len-16\)/);
  });

  it('★ 窄栏（≤420）头部与步骤树内边距收成 12px，标题允许两行', () => {
    expect(DETAIL_CSS).toMatch(/@container \(max-width: 420px\) \{[^}]*\.head \{[^}]*padding-inline: var\(--wb-len-12\)/);
    expect(DETAIL_CSS).toContain('@container (max-width: 420px) {');
    expect(DETAIL_CSS).toMatch(/\.title \{[^}]*-webkit-line-clamp: 2/);
    expect(TREE_CSS).toMatch(/@container \(max-width: 420px\) \{[^}]*\.tree \{[^}]*padding-inline: var\(--wb-len-12\)/);
  });
});
