import { describe, expect, it } from 'vitest';
import { jsonOf, payloadOf, tabsOf } from '../diy-browser/browser-result';

const ROWS = [
  { page: 'p1', url: 'https://a.example.com/' },
  { page: 'p2', url: 'about:blank' },
];

describe('浏览器结果解码：一条返回一个解包口', () => {
  it('★ tabsOf 认 value 数组、value.data 数组、夹噪声的 stdout 数组与信封 data', () => {
    expect(tabsOf({ stdout: '', value: ROWS })).toEqual(ROWS);
    expect(tabsOf({ stdout: '', value: { data: ROWS } })).toEqual(ROWS);
    expect(tabsOf({ stdout: `warn: x\n${JSON.stringify(ROWS)}`, value: undefined })).toEqual(ROWS);
    expect(tabsOf({ stdout: `warn: x\n${JSON.stringify({ ok: true, data: ROWS })}` })).toEqual(ROWS);
    expect(tabsOf({ stdout: JSON.stringify(ROWS) })).toEqual(ROWS);
  });

  it('★★ 非数组 / 认不出 / 空返回统一 undefined（不混 null / -1 / []）', () => {
    expect(tabsOf({ stdout: '' })).toBeUndefined();
    expect(tabsOf({ stdout: '没有什么' })).toBeUndefined();
    expect(tabsOf({ stdout: '{"ok":true}' })).toBeUndefined();
    expect(tabsOf({ stdout: '', value: { page: 'p1' } })).toBeUndefined();
    expect(tabsOf({ stdout: '[1, null, {"page":"p1"}]' })).toEqual([{ page: 'p1' }]);
  });

  it('★ payloadOf 认对象 value、字符串 value 与 stdout 信封；jsonOf 只抠对象', () => {
    expect(payloadOf({ stdout: '', value: { code: 'not-logged-in' } })).toEqual({ code: 'not-logged-in' });
    expect(payloadOf({ stdout: '', value: '{"code":"x"}' })).toEqual({ code: 'x' });
    expect(payloadOf({ stdout: 'noise {"code":"y"} tail' })).toEqual({ code: 'y' });
    expect(payloadOf({ stdout: '', value: [1, 2] })).toBeUndefined();
    expect(payloadOf('noise {"a":1} tail')).toEqual({ a: 1 });
    expect(jsonOf('null')).toBeUndefined();
    expect(jsonOf('[]')).toBeUndefined();
    expect(jsonOf('{')).toBeUndefined();
    expect(jsonOf('没有什么')).toBeUndefined();
  });
});
