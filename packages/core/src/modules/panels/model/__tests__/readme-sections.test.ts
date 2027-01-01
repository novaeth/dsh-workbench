import { README_SECTION_HEADINGS } from '@dsh-workbench/shared';
import { describe, expect, it } from 'vitest';
import {
  HEADLESS_LABELS,
  readmeDifferenceOf,
  readmeLabelsOf,
  readmeSectionItemsOf,
  readmeSectionOf,
} from '../flow/readme-sections';

describe('README 四段：解析与差异结论', () => {
  it('★ 四段解析分清缺失 / 空数组 / 空项，并把条目 trim 后交出', () => {
    expect(readmeSectionOf(undefined)).toEqual({ ok: false, kind: 'missing' });
    expect(readmeSectionOf('文字')).toEqual({ ok: false, kind: 'missing' });
    expect(readmeSectionOf([])).toEqual({ ok: false, kind: 'empty' });
    expect(readmeSectionOf([' 好 ', ''])).toEqual({ ok: false, kind: 'empty-item', at: 1 });
    expect(readmeSectionOf([' 好 ', 3])).toEqual({ ok: false, kind: 'empty-item', at: 1 });
    expect(readmeSectionOf([' 好 ', ' 两  '])).toEqual({ ok: true, items: ['好', '两'] });
  });

  it('★ 比对读法折叠空白、接受 text 对象，空项或非数组给 null', () => {
    expect(readmeSectionItemsOf(['a  b', { text: ' c\n d ' }])).toEqual(['a b', 'c d']);
    expect(readmeSectionItemsOf([])).toEqual([]);
    expect(readmeSectionItemsOf(undefined)).toBeNull();
    expect(readmeSectionItemsOf(['a', ' '])).toBeNull();
  });

  it('★ 差异结论不看顺序与空白，只报第一处缺或多', () => {
    expect(readmeDifferenceOf(['一', '二'], ['二', ' 一 '])).toBeNull();
    expect(readmeDifferenceOf(['一', '二'], ['一'])).toBe('缺少「二」');
    expect(readmeDifferenceOf(['一'], ['一', '三'])).toBe('多出「三」');
    expect(readmeDifferenceOf([], ['三'])).toBe('多出「三」');
  });

  it('★ 无界面目的地换一套段名，其余用看板段名', () => {
    expect(readmeLabelsOf('headless')).toBe(HEADLESS_LABELS);
    expect(readmeLabelsOf(null)).toBe(README_SECTION_HEADINGS);
    expect(readmeLabelsOf('board')).toBe(README_SECTION_HEADINGS);
    expect(readmeLabelsOf('tweak')).toBe(README_SECTION_HEADINGS);
  });
});
