import { describe, expect, it } from 'vitest';
import { asRecord, isRecord, listOf, looseRecordOf, nonEmptyStringsOf, outsideKeys, pathSegmentsProblem, rawText, recordOf, stringsOf, text, textOrUndefined, texts } from '../guards.js';

describe('text 与 texts', () => {
  it('text 只 trim 字符串，其它回空串', () => {
    expect(text('  a  ')).toBe('a');
    expect(text(undefined)).toBe('');
    expect(text(12)).toBe('');
    expect(text(['a'])).toBe('');
  });

  it('texts 只留字符串', () => {
    expect(texts(['a', 1, 'b', null])).toEqual(['a', 'b']);
    expect(texts('a')).toEqual([]);
    expect(texts(undefined)).toEqual([]);
  });
});

describe('isRecord 与 asRecord', () => {
  it('排除 null 与数组', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('a')).toBe(false);
  });

  it('asRecord 是 record 或 undefined', () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expect(asRecord(null)).toBeUndefined();
    expect(asRecord([1])).toBeUndefined();
  });

  it('★ recordOf 只认记录：数组与非对象都回空对象，记录原样返回', () => {
    const record = { a: 1 };
    expect(recordOf(record)).toBe(record);
    expect(recordOf(null)).toEqual({});
    expect(recordOf([1])).toEqual({});
    expect(recordOf('a')).toEqual({});
  });
});

describe('outsideKeys 与 listOf', () => {
  it('列出未允许的键', () => {
    expect(outsideKeys({ a: 1, b: 2, c: 3 }, ['a', 'c'])).toEqual(['b']);
    expect(outsideKeys({}, ['a'])).toEqual([]);
  });

  it('listOf 用斜杠连接加引号的键', () => {
    expect(listOf(['a', 'b'])).toBe('"a" / "b"');
    expect(listOf([])).toBe('');
  });
});

describe('pathSegmentsProblem', () => {
  it('空串不算问题，空段报错', () => {
    expect(pathSegmentsProblem(undefined, 'response.path')).toBeUndefined();
    expect(pathSegmentsProblem('', 'response.path')).toBeUndefined();
    expect(pathSegmentsProblem('a.b', 'response.path')).toBeUndefined();
    expect(pathSegmentsProblem('a..b', 'response.path')).toBe('response.path 里不许有空段');
    expect(pathSegmentsProblem(' a. .b ', 'response.path')).toBe('response.path 里不许有空段');
  });
});

describe('值守卫口径矩阵', () => {
  it('rawText 不 trim，非串回空串', () => {
    expect(rawText('  a  ')).toBe('  a  ');
    expect(rawText(12)).toBe('');
    expect(rawText(undefined)).toBe('');
  });

  it('textOrUndefined 只回 trim 后的非空串', () => {
    expect(textOrUndefined('  a  ')).toBe('a');
    expect(textOrUndefined('   ')).toBeUndefined();
    expect(textOrUndefined(12)).toBeUndefined();
  });

  it('looseRecordOf 数组也算记录，非对象回空对象', () => {
    expect(looseRecordOf({ a: 1 })).toEqual({ a: 1 });
    expect(looseRecordOf([1, 2])).toEqual([1, 2]);
    expect(looseRecordOf(null)).toEqual({});
    expect(looseRecordOf('a')).toEqual({});
  });

  it('stringsOf 与 nonEmptyStringsOf 的数组态度', () => {
    expect(stringsOf(['a', '', 2, 'b'])).toEqual(['a', '', 'b']);
    expect(stringsOf('a')).toEqual([]);
    expect(nonEmptyStringsOf([' a ', '', '  ', 2, 'b'])).toEqual(['a', 'b']);
    expect(nonEmptyStringsOf(undefined)).toEqual([]);
  });
});
