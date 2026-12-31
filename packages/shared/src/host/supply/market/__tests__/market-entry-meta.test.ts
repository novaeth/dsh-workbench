import { describe, expect, it } from 'vitest';
import {
  acceptanceOfDesign,
  authorNameOf,
  authorPartsOf,
  authorTextOf,
  categoryOfManifest,
  labelsOfManifest,
  marketEntryMetaOf,
} from '../market-entry-meta.js';

const AUTHOR_ROWS: ReadonlyArray<{
  readonly label: string;
  readonly manifest: unknown;
  readonly parts: { readonly name: string; readonly email: string };
  readonly text: string;
  readonly author: string;
}> = [
  {
    label: '字符串带邮箱',
    manifest: { author: '张三 <z@x>' },
    parts: { name: '张三', email: 'z@x' },
    text: '张三 <z@x>',
    author: '张三',
  },
  {
    label: '字符串只写名字',
    manifest: { author: ' 张三 ' },
    parts: { name: '张三', email: '' },
    text: '张三',
    author: '张三',
  },
  {
    label: '对象带邮箱',
    manifest: { author: { name: ' 张三 ', email: ' z@x ' } },
    parts: { name: '张三', email: 'z@x' },
    text: '张三 <z@x>',
    author: '张三',
  },
  {
    label: '对象只写名字',
    manifest: { author: { name: '张三' } },
    parts: { name: '张三', email: '' },
    text: '张三',
    author: '张三',
  },
  {
    label: '缺省',
    manifest: {},
    parts: { name: '', email: '' },
    text: '',
    author: '',
  },
  {
    label: 'null',
    manifest: { author: null },
    parts: { name: '', email: '' },
    text: '',
    author: '',
  },
  {
    label: '字符串带尾注',
    manifest: { author: 'Foo <a@b.c> 尾注' },
    parts: { name: 'Foo', email: 'a@b.c' },
    text: 'Foo <a@b.c>',
    author: 'Foo',
  },
  {
    label: '字符串空尖括号',
    manifest: { author: 'Foo <>' },
    parts: { name: 'Foo', email: '' },
    text: 'Foo',
    author: 'Foo',
  },
];

describe('author 三口径（name 取解析后的名字，两种写法同解）', () => {
  for (const row of AUTHOR_ROWS) {
    it(`${row.label}：parts / text / name`, () => {
      expect(authorPartsOf(row.manifest)).toEqual(row.parts);
      expect(authorTextOf(row.manifest)).toBe(row.text);
      expect(authorNameOf(row.manifest)).toBe(row.author);
    });
  }

  it('非对象作者按缺省处理', () => {
    expect(authorPartsOf(null)).toEqual({ name: '', email: '' });
    expect(authorTextOf(42)).toBe('');
    expect(authorNameOf('张三')).toBe('');
  });
});

describe('labelsOfManifest', () => {
  it('去重 trim 非空字符串', () => {
    const manifest = { dsh: { workbench: { market: { labels: [' 工具 ', '工具', '', 3, ' AI '] } } } };
    expect(labelsOfManifest(manifest)).toEqual(['工具', 'AI']);
  });

  it('非数组回空', () => {
    expect(labelsOfManifest({ dsh: { workbench: { market: { labels: '工具' } } } })).toEqual([]);
    expect(labelsOfManifest({})).toEqual([]);
    expect(labelsOfManifest(null)).toEqual([]);
  });
});

describe('categoryOfManifest', () => {
  it('取 dsh.workbench.market.category 并 trim', () => {
    expect(categoryOfManifest({ dsh: { workbench: { market: { category: ' 效率 ' } } } })).toBe('效率');
  });

  it('非字符串或缺失回空', () => {
    expect(categoryOfManifest({ dsh: { workbench: { market: { category: 42 } } } })).toBe('');
    expect(categoryOfManifest({})).toBe('');
    expect(categoryOfManifest(null)).toBe('');
  });
});

describe('marketEntryMetaOf', () => {
  it('全字段组装', () => {
    const manifest = {
      name: '@demo/mod',
      title: { zh: ' 探针 ', en: 'Probe' },
      description: ' 一句话 ',
      author: { name: '张三', email: 'z@x' },
      homepage: ' https://example.com ',
      keywords: [' 工具 ', '工具', '效率'],
      dsh: {
        workbench: {
          unit: ' demo ',
          market: { category: ' 效率 ', labels: [' 标签 ', '标签'] },
          card: { order: 3 },
        },
      },
    };
    expect(marketEntryMetaOf(manifest)).toEqual({
      title: { zh: '探针', en: 'Probe' },
      description: { zh: '一句话' },
      author: '张三 <z@x>',
      homepage: 'https://example.com',
      metadata: {
        workbench: true,
        unit: 'demo',
        category: '效率',
        labels: ['标签'],
        keywords: ['工具', '效率'],
        sortKeys: { order: 3 },
      },
    });
  });

  it('最小 manifest 只回 metadata.workbench', () => {
    expect(marketEntryMetaOf({ name: '@demo/min' })).toEqual({ metadata: { workbench: true } });
    expect(marketEntryMetaOf(null)).toEqual({ metadata: { workbench: true } });
  });

  it('title 字符串与单语对象', () => {
    expect(marketEntryMetaOf({ title: ' 名字 ' }).title).toEqual({ zh: '名字' });
    expect(marketEntryMetaOf({ title: { zh: '', en: 'English' } }).title).toEqual({ en: 'English' });
    expect(marketEntryMetaOf({ title: '   ' }).title).toBeUndefined();
    expect(marketEntryMetaOf({ title: { zh: '', en: '' } }).title).toBeUndefined();
  });

  it('字符串作者写 author、metadata.author 与 authorTextOf 同解（对象也取「名字 <邮箱>」）、order 非数字不写', () => {
    const meta = marketEntryMetaOf({
      author: 'Ada',
      homepage: '   ',
      keywords: 'x',
      dsh: { workbench: { card: { order: '3' } } },
    });
    expect(meta).toEqual({ author: 'Ada', metadata: { workbench: true } });
    expect(marketEntryMetaOf({ author: { name: '张三', email: 'z@x' } }).author).toBe('张三 <z@x>');
  });
});

describe('acceptanceOfDesign', () => {
  it('非对象 / acceptance 非数组 / 空', () => {
    expect(acceptanceOfDesign(null)).toEqual({ total: 0, checked: 0 });
    expect(acceptanceOfDesign('x')).toEqual({ total: 0, checked: 0 });
    expect(acceptanceOfDesign({ acceptance: 'x' })).toEqual({ total: 0, checked: 0 });
    expect(acceptanceOfDesign({ acceptance: [] })).toEqual({ total: 0, checked: 0 });
  });

  it('只数 checked === true 的行', () => {
    const design = {
      acceptance: [{ checked: true }, { checked: false }, { checked: 'true' }, { text: 'x' }, null],
    };
    expect(acceptanceOfDesign(design)).toEqual({ total: 5, checked: 1 });
  });

  it('全勾且 acceptedAt 是字符串', () => {
    const design = { acceptance: [{ checked: true }, { checked: true }], acceptedAt: '2026-12-30' };
    expect(acceptanceOfDesign(design)).toEqual({ total: 2, checked: 2, acceptedAt: '2026-12-30' });
  });

  it('acceptedAt 非字符串不带该键', () => {
    const row = acceptanceOfDesign({ acceptance: [{ checked: true }], acceptedAt: 123 });
    expect(row).toEqual({ total: 1, checked: 1 });
    expect('acceptedAt' in row).toBe(false);
  });
});
