import { describe, expect, it } from 'vitest';
import type { SessionId, SessionSearchItem, SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  SEARCH_QUERY_MAX_CODE_UNITS,
  sanitizeSearchQuery,
  searchTermsOf,
  sessionSearchHits,
} from '../session-search';

function row(id: string, patch: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id,
    displayTitle: id,
    blank: false,
    running: false,
    updatedAt: 1,
    retainedBy: {},
    ...patch,
  } as SessionSummary;
}

function snapshot(rows: readonly SessionSummary[]): SessionsSnapshot {
  const byId: Record<string, SessionSummary> = {};
  for (const item of rows) byId[item.id] = item;
  return { byId, projectionsBySession: {} } as unknown as SessionsSnapshot;
}

function workspace(id: string, title: string, sessionIds: string[]): WorkspaceView {
  return {
    workspaceId: id,
    path: `/work/${id}`,
    title,
    sessionIds,
    createdAt: '',
    updatedAt: '',
  } as unknown as WorkspaceView;
}

function item(sessionId: string, patch: Partial<SessionSearchItem> = {}): SessionSearchItem {
  return {
    sessionId: sessionId as SessionId,
    field: 'prompt',
    snippet: `snippet ${sessionId}`,
    highlights: [{ start: 0, end: 7 }],
    ...patch,
  } as SessionSearchItem;
}

describe('sanitizeSearchQuery / searchTermsOf', () => {
  it('★ 去掉 NUL，超过 500 个 UTF-16 码元时截断且不拆代理对', () => {
    expect(sanitizeSearchQuery('a\u0000b')).toBe('ab');
    expect(sanitizeSearchQuery('a'.repeat(600))).toHaveLength(SEARCH_QUERY_MAX_CODE_UNITS);
    expect(sanitizeSearchQuery(`${'a'.repeat(499)}😀`)).toBe('a'.repeat(499));
    expect(sanitizeSearchQuery(`${'a'.repeat(498)}😀b`)).toBe(`${'a'.repeat(498)}😀`);
  });

  it('★ 分词：小写、忽略引号、按空白切', () => {
    expect(searchTermsOf('  Foo "bar baz"  ')).toEqual(['foo', 'bar', 'baz']);
    expect(searchTermsOf('   ')).toEqual([]);
  });
});

describe('sessionSearchHits', () => {
  const rows = [
    row('blank', { blank: true }),
    row('alpha', { displayTitle: 'Alpha 方案', updatedAt: 3 }),
    row('beta', { displayTitle: 'Beta 复盘', updatedAt: 2 }),
    row('gamma', { displayTitle: 'Gamma', updatedAt: 1 }),
    row('child', { displayTitle: '子代理', origin: 'subagent' }),
    row('archived', { displayTitle: '归档会话', updatedAt: 4 }),
  ];
  const list = snapshot(rows);
  const w1 = workspace('w1', '工作台', ['alpha', 'beta', 'blank', 'child', 'archived']);
  const w2 = workspace('w2', '另一个项目', ['gamma']);
  const archivedIds = new Set(['archived']);

  it('★ 只搜传入工作区；标题与 id 分词命中按最近更新排；空白、子代理、归档不算', () => {
    const hits = sessionSearchHits({
      workspaces: [w1],
      list,
      archivedIds,
      query: 'a',
    }).hits;

    expect(hits.map((hit) => hit.row.id)).toEqual(['alpha', 'beta']);
    expect(hits.map((hit) => hit.title)).toEqual(['Alpha 方案', 'Beta 复盘']);
  });

  it('★ 多个词都要命中（标题或 id 里出现即可）；引号不参与匹配', () => {
    const one = sessionSearchHits({ workspaces: [w1], list, archivedIds, query: 'alpha 方案' });
    expect(one.hits.map((hit) => hit.row.id)).toEqual(['alpha']);
    const gap = sessionSearchHits({ workspaces: [w1], list, archivedIds, query: 'alpha 复盘' });
    expect(gap.hits).toEqual([]);
    const quoted = sessionSearchHits({ workspaces: [w1], list, archivedIds, query: '"beta"' });
    expect(quoted.hits.map((hit) => hit.row.id)).toEqual(['beta']);
  });

  it('★ 本地命中在前，宿主内容命中按流序追加；跨工作区、未知 id、重复项都不收', () => {
    const result = sessionSearchHits({
      workspaces: [w1],
      list,
      archivedIds,
      query: '关键词',
      items: [
        item('gamma'),
        item('beta', { snippet: 'beta 命中', field: 'response', highlights: [{ start: 0, end: 4 }] }),
        item('archived'),
        item('missing'),
        item('beta', { snippet: '重复的' }),
        item('alpha', { snippet: 'alpha 命中', field: 'tool-call', highlights: [{ start: 0, end: 5 }] }),
      ],
      hasMore: true,
    });

    expect(result.hits.map((hit) => hit.row.id)).toEqual(['beta', 'alpha']);
    expect(result.hits.map((hit) => hit.snippet)).toEqual(['beta 命中', 'alpha 命中']);
    expect(result.hits.map((hit) => hit.field)).toEqual(['response', 'tool-call']);
    expect(result.hits[0]?.highlights).toEqual([{ start: 0, end: 4 }]);
    expect(result.hasMore).toBe(true);
  });

  it('★ 标题命中的行不会重复追加，但会带上宿主那条的摘要与字段', () => {
    const result = sessionSearchHits({
      workspaces: [w1],
      list,
      archivedIds,
      query: 'beta',
      items: [item('beta', { snippet: 'beta 摘要' }), item('alpha', { snippet: 'alpha 摘要' })],
    });

    expect(result.hits.map((hit) => hit.row.id)).toEqual(['beta', 'alpha']);
    expect(result.hits[0]?.snippet).toBe('beta 摘要');
    expect(result.hits[1]?.snippet).toBe('alpha 摘要');
  });

  it('★ 列表还没有标题时，用宿主返回的 title 兜底', () => {
    const unnamed = row('unnamed', { displayTitle: '' });
    const result = sessionSearchHits({
      workspaces: [workspace('w', '工作区', ['unnamed'])],
      list: snapshot([unnamed]),
      archivedIds: new Set(),
      query: '索引标题',
      items: [item('unnamed', { title: '索引标题', snippet: '命中' })],
    });
    expect(result.hits[0]?.title).toBe('索引标题');
  });

  it('★ 结果按 limit 切片，本地超出或宿主 hasMore 都会让 hasMore 为真', () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      row(`s${index}`, { displayTitle: `match ${index}`, updatedAt: index }),
    );
    const workspaceRows = snapshot(many);
    const workspaces = [workspace('w', '工作台', many.map((entry) => entry.id))];

    const defaults = sessionSearchHits({ workspaces, list: workspaceRows, archivedIds: new Set(), query: 'match' });
    expect(defaults.hits).toHaveLength(20);
    expect(defaults.hasMore).toBe(true);

    const limited = sessionSearchHits({ workspaces, list: workspaceRows, archivedIds: new Set(), query: 'match', limit: 5 });
    expect(limited.hits).toHaveLength(5);
    expect(limited.hasMore).toBe(true);

    const hostMore = sessionSearchHits({
      workspaces: [w1],
      list,
      archivedIds,
      query: 'beta',
      hasMore: true,
    });
    expect(hostMore.hasMore).toBe(true);
  });

  it('★ 空查询给空结果', () => {
    expect(sessionSearchHits({ workspaces: [w1, w2], list, archivedIds, query: '   ' })).toEqual({
      hits: [],
      hasMore: false,
    });
  });
});
