import { describe, expect, it } from 'vitest';
import { localizedOf, localizedStrictOf } from '../localized.js';

describe('localized：{ zh, en } 文本的宽松与严格两档', () => {
  it('★ 宽松档默认只收对象、任一语言即可、逐项 trim 去空', () => {
    expect(localizedOf({ zh: ' 中文 ', en: ' ' })).toEqual({ zh: '中文' });
    expect(localizedOf({ zh: '', en: 'English' })).toEqual({ en: 'English' });
    expect(localizedOf({ zh: ' ', en: '' })).toBeUndefined();
    expect(localizedOf('纯字符串')).toBeUndefined();
    expect(localizedOf(['zh'])).toBeUndefined();
    expect(localizedOf(null)).toBeUndefined();
  });

  it('★★ allowString 才把纯字符串当作 zh；空串仍不算', () => {
    expect(localizedOf('  纯字符串 ', { allowString: true })).toEqual({ zh: '纯字符串' });
    expect(localizedOf('   ', { allowString: true })).toBeUndefined();
  });

  it('★★ 严格档要求中英两语都非空', () => {
    expect(localizedStrictOf({ zh: ' 中文 ', en: ' English ' })).toEqual({ zh: '中文', en: 'English' });
    expect(localizedStrictOf({ zh: '中文', en: ' ' })).toBeUndefined();
    expect(localizedStrictOf({ en: 'English' })).toBeUndefined();
    expect(localizedStrictOf('纯字符串')).toBeUndefined();
  });
});
