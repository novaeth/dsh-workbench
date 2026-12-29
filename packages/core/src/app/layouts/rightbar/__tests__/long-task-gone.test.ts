import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const CSS = read('shell/Rightbar.module.css');

describe('长任务详情：那一趟已经没了', () => {
  it('★ 空态占满右栏并居中', () => {
    expect(CSS).toMatch(/\.longTaskGone \{[^}]*justify-content: center/);
    expect(CSS).toMatch(/\.longTaskGone \{[^}]*height: 100%/);
  });
});
