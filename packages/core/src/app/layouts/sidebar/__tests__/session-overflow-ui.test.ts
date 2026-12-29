import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const EMPTY_CSS = read('session/SessionEmpty.module.css');
const OVERFLOW_CSS = read('session/SessionOverflow.module.css');
const ROW_CSS = read('session/SessionRow.module.css');

function rule(selector: string): string {
  const start = ROW_CSS.indexOf(`${selector} {`);
  return ROW_CSS.slice(start, ROW_CSS.indexOf('}', start));
}

describe('会话空态与「加载更多」的样式', () => {
  it('★ 空态是图标 + 文案，文案居中并留出上方距离', () => {
    expect(EMPTY_CSS).toContain('align-items: center');
    expect(EMPTY_CSS).toContain('margin-top: var(--wb-len-72)');
    expect(EMPTY_CSS).toContain('color: var(--dsw-alias-label-caption)');
  });

  it('★ 展开行的文字压在会话标题那条左边线上：行内边距 8 + 前导槽 16 + 标题外边距 4', () => {
    expect(rule('.row')).toMatch(/padding:\s*0 var\(--wb-len-8\)/);
    expect(rule('.leading')).toMatch(/width:\s*var\(--wb-len-16\)/);
    expect(rule('.title')).toMatch(/margin:\s*0 var\(--wb-len-6\) 0 var\(--wb-len-4\)/);
    expect(OVERFLOW_CSS).toContain(
      'calc(var(--wb-len-8) + var(--wb-len-16) + var(--wb-len-4))',
    );
    expect(OVERFLOW_CSS).not.toContain('var(--wb-len-12) + var(--wb-len-16)');
  });
});
