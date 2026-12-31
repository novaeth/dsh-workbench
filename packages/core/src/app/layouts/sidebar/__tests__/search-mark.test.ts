import { describe, expect, it } from 'vitest';
import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { searchTermsOf, sessionSearchHits } from '@/modules/sessions';
import { markedSegments, queryRanges, snippetSegments } from '../search/search-mark';

function textOf(segments: readonly { readonly text: string }[]): string {
  return segments.map((segment) => segment.text).join('');
}

function markedOf(segments: readonly { readonly text: string; readonly marked: boolean }[]): string[] {
  return segments.filter((segment) => segment.marked).map((segment) => segment.text);
}

describe('search-mark', () => {
  it('★ queryRanges：忽略大小写、合并重叠/相邻区间', () => {
    expect(queryRanges('Alpha 方案 alpha', searchTermsOf('alpha'))).toEqual([
      { start: 0, end: 5 },
      { start: 9, end: 14 },
    ]);
    expect(queryRanges('foobar', searchTermsOf('foo bar'))).toEqual([{ start: 0, end: 6 }]);
    expect(queryRanges('foobar', searchTermsOf('"foo"'))).toEqual([{ start: 0, end: 3 }]);
    expect(queryRanges('İ', searchTermsOf('i'))).toEqual([]);
    expect(queryRanges('abc', searchTermsOf('   '))).toEqual([]);
  });

  it('★ markedSegments：把命中切成普通/标记片段', () => {
    const segments = markedSegments('Alpha beta', searchTermsOf('beta'));
    expect(textOf(segments)).toBe('Alpha beta');
    expect(markedOf(segments)).toEqual(['beta']);
  });

  it('★ 对偶行为锁：标题命中 ⇔ 标题高亮至少一个区间', () => {
    const rows = ['Alpha 方案', 'Beta 复盘', 'foo bar'].map((displayTitle, index) => ({
      id: `row-${index}`,
      displayTitle,
      blank: false,
      running: false,
      updatedAt: index + 1,
      retainedBy: {},
    })) as unknown as SessionSummary[];
    const list = {
      byId: Object.fromEntries(rows.map((row) => [row.id, row])),
      projectionsBySession: {},
    } as unknown as SessionsSnapshot;
    const workspaces = [
      {
        workspaceId: 'w1',
        path: '/w1',
        title: 'w',
        sessionIds: rows.map((row) => row.id),
        createdAt: '',
        updatedAt: '',
      },
    ] as unknown as WorkspaceView[];
    for (const query of ['alpha', '"beta"', 'foo bar', 'beta 复盘', 'gamma', '  ']) {
      for (const row of rows) {
        const hit = sessionSearchHits({ workspaces, list, archivedIds: new Set(), query }).hits.some(
          (item) => item.row.id === row.id,
        );
        const marked = queryRanges(row.displayTitle, searchTermsOf(query)).length > 0;
        expect(marked).toBe(hit);
      }
    }
  });

  it('★ snippetSegments：保留命中高亮，越界区间跳过', () => {
    const segments = snippetSegments(
      'hello world',
      [
        { start: 0, end: 5 },
        { start: 8, end: 99 },
      ],
      'prompt',
    );
    expect(textOf(segments)).toBe('hello world');
    expect(markedOf(segments)).toEqual(['hello']);
  });

  it('★ 命中靠后时开头截到整字符并加省略号', () => {
    const snippet = `${'x'.repeat(30)}needle`;
    const segments = snippetSegments(snippet, [{ start: 30, end: 36 }], 'prompt');
    const text = textOf(segments);
    expect(text.startsWith('…')).toBe(true);
    expect(text).toBe(`…${snippet.slice(14)}`);
    expect(markedOf(segments)).toEqual(['needle']);
  });

  it('★ 截断点落在代理对中间时回退一个码元，不切出半个 emoji', () => {
    const snippet = `abc😀${'x'.repeat(15)}needle`;
    const segments = snippetSegments(snippet, [{ start: 20, end: 26 }], 'prompt');
    const joined = textOf(segments);
    expect(joined).toBe(`…${snippet.slice(3)}`);
    expect(joined.charCodeAt(1)).toBe('😀'.charCodeAt(0));
    expect(markedOf(segments)).toEqual(['needle']);
  });

  it('★ tool-call 摘要解开 JSON 转义，高亮区间跟着显示文本走', () => {
    const stored = 'run \\"hi\\" now';
    const segments = snippetSegments(stored, [{ start: 4, end: 6 }], 'tool-call');
    expect(textOf(segments)).toBe('run "hi" now');
    expect(markedOf(segments)).toEqual(['"']);
  });

  it('★ 普通摘要折叠连续空白；unicode 转义也解码', () => {
    expect(textOf(snippetSegments('a\n\n b', [], 'prompt'))).toBe('a b');
    expect(textOf(snippetSegments('\\u4f60好', [], 'tool-call'))).toBe('你好');
  });

  it('★ 多处命中时以最长的相邻命中串为准决定截断开头', () => {
    const snippet = `${'a'.repeat(25)}target${'b'.repeat(5)}hitmore`;
    const segments = snippetSegments(
      snippet,
      [
        { start: 25, end: 31 },
        { start: 36, end: 39 },
      ],
      'prompt',
    );
    expect(textOf(segments)).toBe(`…${snippet.slice(9)}`);
    expect(markedOf(segments)).toEqual(['target', 'hit']);
  });
});
