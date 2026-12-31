import { describe, expect, it } from 'vitest';
import {
  filterMarketEntries,
  marketEntryHaystackOf,
  marketEntryMatches,
  type MarketEntryFilterFields,
  type MarketEntryFilterState,
} from '../market-entry-filter';

function fields(overrides: Partial<MarketEntryFilterFields> = {}): MarketEntryFilterFields {
  return {
    name: '@a/weekly-card',
    title: { zh: '周报卡片', en: 'Weekly Card' },
    description: { zh: '帮你写周报', en: 'Writes weekly reports' },
    author: 'alice',
    category: 'workbench',
    labels: ['workbench', 'data'],
    keywords: ['周报', 'digest'],
    ...overrides,
  };
}

const unfiltered: MarketEntryFilterState = { query: '', category: null, labels: [] };

describe('marketEntryHaystackOf', () => {
  it('拼齐 name / 双语标题与描述 / author / labels / keywords 并转小写', () => {
    const text = marketEntryHaystackOf(fields());
    expect(text).toBe('@a/weekly-card 周报卡片 weekly card 帮你写周报 writes weekly reports alice workbench data 周报 digest');
    expect(text).toBe(text.toLowerCase());
  });

  it('category 不进命中文本，缺省字段只留空位', () => {
    const text = marketEntryHaystackOf({ name: 'plain', category: 'ops' });
    expect(text.trim()).toBe('plain');
    expect(text.includes('ops')).toBe(false);
  });
});

describe('marketEntryMatches', () => {
  it('空 query / null 分类 / 空标签全命中', () => {
    expect(marketEntryMatches(fields(), unfiltered)).toBe(true);
    expect(marketEntryMatches(fields({ labels: undefined, keywords: undefined }), unfiltered)).toBe(true);
  });

  it('query 命中每个字段（中英文各自都能命中）', () => {
    const one = fields();
    for (const query of ['weekly-card', '周报卡片', 'Weekly Card', '帮你写周报', 'writes weekly', 'alice', 'workbench', 'data', 'digest']) {
      expect(marketEntryMatches(one, { ...unfiltered, query }), query).toBe(true);
    }
  });

  it('query 前后空白与大小写不敏感，不命中时不匹配', () => {
    const one = fields();
    expect(marketEntryMatches(one, { ...unfiltered, query: '  WEEKLY  ' })).toBe(true);
    expect(marketEntryMatches(one, { ...unfiltered, query: '   ' })).toBe(true);
    expect(marketEntryMatches(one, { ...unfiltered, query: 'nope' })).toBe(false);
    expect(marketEntryMatches(one, { ...unfiltered, query: 'ops' })).toBe(false);
  });

  it('分类严格相等，null 不筛', () => {
    const one = fields();
    expect(marketEntryMatches(one, { ...unfiltered, category: 'workbench' })).toBe(true);
    expect(marketEntryMatches(one, { ...unfiltered, category: 'data' })).toBe(false);
    expect(marketEntryMatches(fields({ category: undefined }), { ...unfiltered, category: 'workbench' })).toBe(false);
  });

  it('标签多选是 AND：每个标签都要在 entry.labels 里', () => {
    const one = fields();
    expect(marketEntryMatches(one, { ...unfiltered, labels: ['workbench'] })).toBe(true);
    expect(marketEntryMatches(one, { ...unfiltered, labels: ['workbench', 'data'] })).toBe(true);
    expect(marketEntryMatches(one, { ...unfiltered, labels: ['workbench', 'missing'] })).toBe(false);
    expect(marketEntryMatches(fields({ labels: undefined }), { ...unfiltered, labels: ['workbench'] })).toBe(false);
  });

  it('分类、标签与 query 同时生效', () => {
    const one = fields();
    const state = { query: '周报', category: 'workbench', labels: ['data'] };
    expect(marketEntryMatches(one, state)).toBe(true);
    expect(marketEntryMatches(one, { ...state, category: 'other' })).toBe(false);
    expect(marketEntryMatches(one, { ...state, query: 'nope' })).toBe(false);
  });
});

describe('filterMarketEntries', () => {
  const rows = [
    { id: 1, fields: fields() },
    { id: 2, fields: fields({ name: '@a/other', title: { en: 'Other' }, description: undefined, keywords: undefined, category: 'data', labels: ['cmdb'] }) },
    { id: 3, fields: fields({ name: '@a/third', title: undefined, description: undefined, keywords: ['service'] }) },
  ];

  it('保留原序并返回原对象', () => {
    const hit = filterMarketEntries(rows, (row) => row.fields, { query: 'service', category: null, labels: [] });
    expect(hit).toEqual([rows[2]]);
    expect(hit[0]).toBe(rows[2]);
    const all = filterMarketEntries(rows, (row) => row.fields, unfiltered);
    expect(all).toEqual(rows);
    expect(all[0]).toBe(rows[0]);
  });

  it('按标签折单值：label 对应一元素 labels', () => {
    const hit = filterMarketEntries(rows, (row) => row.fields, { query: '', category: null, labels: ['cmdb'] });
    expect(hit.map((row) => row.id)).toEqual([2]);
  });
});
