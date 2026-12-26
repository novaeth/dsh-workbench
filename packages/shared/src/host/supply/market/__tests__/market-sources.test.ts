import { describe, expect, it } from 'vitest';
import { currentMarketSourceOf, marketSourceOf, parseMarketSources, publishableSourcesOf, publishDestinationOf } from '../market-sources.js';

const RAW = JSON.stringify({
  sources: [
    {
      id: 'team',
      label: '团队',
      kind: 'git',
      url: 'https://git.example.com/team/market.git',
      ref: 'main',
      policy: 'artifacts-in-repo',
    },
    { id: 'read', label: '只读', kind: 'http', url: 'https://example.com/market.json' },
    { id: 'bad', label: '坏' },
    { id: 'bad-kind', label: '坏', kind: 'ftp', url: 'https://example.com/market.json' },
  ],
  selected: 'team',
  transports: { 'git.example.com': 'ssh', '': 'https', 'other.example.com': 'ftp', 'third.example.com': 'https' },
});

describe('parseMarketSources', () => {
  it('按形状解析 sources.json：过滤不合格来源、留住合规来源，并过滤 transports', () => {
    const parsed = parseMarketSources(JSON.parse(RAW));

    expect(parsed.payload.sources.map((source) => source.id)).toEqual(['team', 'read']);
    expect(parsed.payload.selected).toBe('team');
    expect(parsed.payload.transports).toEqual({ 'git.example.com': 'ssh', 'third.example.com': 'https' });
    expect(parsed.problems).toHaveLength(2);
  });

  it('无效 selected 视为没有选中项：不命中列表、缺省、类型不对都落到 null', () => {
    const withTeam = { sources: [{ id: 'team', label: '团队', kind: 'http', url: 'https://example.com/m.json' }] };

    expect(parseMarketSources({ ...withTeam, selected: 'gone' }).payload.selected).toBeNull();
    expect(parseMarketSources(withTeam).payload.selected).toBeNull();
    expect(parseMarketSources({ ...withTeam, selected: 5 }).payload.selected).toBeNull();
    expect(parseMarketSources('nonsense').payload).toEqual({ sources: [], selected: null, transports: {} });
  });

});

describe('currentMarketSourceOf', () => {
  const source = (id: string, policy?: 'artifacts-in-repo' | 'catalog-only') => ({
    id,
    label: id,
    kind: 'git' as const,
    url: `https://git.example.com/${id}/market.git`,
    ...(policy === undefined ? {} : { policy }),
  });
  const payload = (selected: string | null) => ({
    sources: [source('first', 'artifacts-in-repo'), source('second', 'artifacts-in-repo')],
    selected,
  });

  it('选中项命中时返回那一项', () => {
    expect(currentMarketSourceOf(payload('second'))?.id).toBe('second');
  });

  it('没有选中项时不按列表回退到第一项，失效选中项也算没有', () => {
    expect(currentMarketSourceOf(payload(null))).toBeUndefined();
    expect(currentMarketSourceOf(payload('gone'))).toBeUndefined();
  });
});

describe('marketSourceOf', () => {
  const source = (id: string) => ({
    id,
    label: id,
    kind: 'http' as const,
    url: `https://example.com/${id}.json`,
  });
  const payload = (selected: string | null) => ({
    sources: [source('first'), source('second')],
    selected,
  });

  it('显式 id 只按精确 id 找，优先于当前选中项', () => {
    expect(marketSourceOf(payload('second'), 'first')?.id).toBe('first');
    expect(marketSourceOf(payload('second'), '  first  ')?.id).toBe('first');
  });

  it('未给或空 id 时取当前来源，不回退列表第一项', () => {
    expect(marketSourceOf(payload('second'))?.id).toBe('second');
    expect(marketSourceOf(payload('second'), '')?.id).toBe('second');
    expect(marketSourceOf(payload(null))).toBeUndefined();
    expect(marketSourceOf(payload('gone'))).toBeUndefined();
  });

  it('显式 id 不存在时返回 undefined，不回退当前来源', () => {
    expect(marketSourceOf(payload('second'), 'gone')).toBeUndefined();
  });
});

describe('publishableSourcesOf', () => {
  it('只挑可发布来源：git 且 policy 是 artifacts-in-repo', () => {
    const sources = [
      { id: 'http', label: '读', kind: 'http' as const, url: 'https://example.com/m.json' },
      { id: 'plain', label: '无印章', kind: 'git' as const, url: 'https://git.example.com/plain.git' },
      { id: 'read', label: '只读', kind: 'git' as const, url: 'https://git.example.com/read.git', policy: 'catalog-only' as const },
      { id: 'writable', label: '可写', kind: 'git' as const, url: 'https://git.example.com/writable.git', policy: 'artifacts-in-repo' as const },
    ];

    expect(publishableSourcesOf({ sources, selected: 'http' }).map((source) => source.id)).toEqual(['writable']);
  });
});

describe('publishDestinationOf', () => {
  const source = (
    id: string,
    options: { kind?: 'git' | 'http'; policy?: 'artifacts-in-repo' | 'catalog-only' } = {},
  ) => ({
    id,
    label: id,
    kind: options.kind ?? 'git',
    url:
      options.kind === 'http'
        ? `https://example.com/${id}.json`
        : `https://git.example.com/${id}/market.git`,
    ...(options.policy === undefined ? {} : { policy: options.policy }),
  });
  const writable = (id: string) => source(id, { policy: 'artifacts-in-repo' });
  const readonly = (id: string) => source(id, { policy: 'catalog-only' });

  it('显式 id 命中就发那个源，即便它是只读；http 或不存在的不算发布目的地', () => {
    const payload = { sources: [writable('team'), readonly('read'), source('web', { kind: 'http' })], selected: 'team' };

    expect(publishDestinationOf(payload, 'read')?.id).toBe('read');
    expect(publishDestinationOf(payload, 'web')).toBeUndefined();
    expect(publishDestinationOf(payload, 'nope')).toBeUndefined();
  });

  it('唯一可发布源直接用，不看当前选中项是谁', () => {
    const payload = { sources: [readonly('read'), writable('team')], selected: 'read' };

    expect(publishDestinationOf(payload)?.id).toBe('team');
  });

  it('多个可发布源时取选中的那一项；没选中或选中项不可发布就不猜', () => {
    const sources = [writable('a'), writable('b'), readonly('read')];

    expect(publishDestinationOf({ sources, selected: 'b' })?.id).toBe('b');
    expect(publishDestinationOf({ sources, selected: 'read' })).toBeUndefined();
    expect(publishDestinationOf({ sources, selected: null })).toBeUndefined();
  });

  it('没有可发布源时退回选中的 git 源，选中项不可用就当没有', () => {
    const gitOnly = { sources: [readonly('read'), source('web', { kind: 'http' })], selected: 'read' };

    expect(publishDestinationOf(gitOnly)?.id).toBe('read');
    expect(publishDestinationOf({ ...gitOnly, selected: 'web' })).toBeUndefined();
    expect(publishDestinationOf({ ...gitOnly, selected: null })).toBeUndefined();
  });
});
