import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string =>
  readFileSync(new URL(name, HERE), 'utf8').replaceAll('\r\n', '\n');

const SEAT = read('shell/LongTaskDetailSeat.tsx');
const CSS = read('shell/Rightbar.module.css');

describe('长任务详情：那一趟已经没了', () => {
  it('★★ 空态自己带返回钮，不把它甩到面板最底下', () => {
    expect(SEAT).toContain("title: t('longTask.detail.gone')");
    expect(SEAT).toContain("hint: t('longTask.detail.goneHint')");
    expect(SEAT).toContain('action: h(');
    expect(SEAT).toContain("t('longTask.detail.back')");
  });

  it('★ 空态占满右栏并居中', () => {
    expect(CSS).toMatch(/\.longTaskGone \{[^}]*justify-content: center/);
    expect(CSS).toMatch(/\.longTaskGone \{[^}]*height: 100%/);
  });
});
