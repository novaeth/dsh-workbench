import { describe, expect, it } from 'vitest';
import { looseJsonOf } from '../loose-json.js';

describe('looseJsonOf：从夹着人话的文本里取一段 JSON', () => {
  it('★ 整段、前缀、尾随文字与行首候选都能认出', () => {
    expect(looseJsonOf('{"a":1}')).toEqual({ a: 1 });
    expect(looseJsonOf('warn: x\n[1,2]')).toEqual([1, 2]);
    expect(looseJsonOf('result: {"a":1} done')).toEqual({ a: 1 });
    expect(looseJsonOf('warn\n{"a":1}\nmore text')).toEqual({ a: 1 });
    expect(looseJsonOf('')).toBeUndefined();
    expect(looseJsonOf('没有什么')).toBeUndefined();
  });

  it('★ fenced 先剥 ```json 围栏；不开就不剥', () => {
    expect(looseJsonOf('```json\n{"a":1}\n```', { fenced: true })).toEqual({ a: 1 });
    expect(looseJsonOf('```\n{"a":1}\n```', { fenced: true })).toEqual({ a: 1 });
  });

  it('★★ shape 只收指定类型：object 不收数组、array 不收对象', () => {
    expect(looseJsonOf('[1,2]', { shape: 'object' })).toBeUndefined();
    expect(looseJsonOf('{"a":1}', { shape: 'object' })).toEqual({ a: 1 });
    expect(looseJsonOf('{"a":1}', { shape: 'array' })).toBeUndefined();
    expect(looseJsonOf('warn [1,2]', { shape: 'array' })).toEqual([1, 2]);
    expect(looseJsonOf('null', { shape: 'object' })).toBeUndefined();
  });
});
