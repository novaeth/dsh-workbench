import { describe, expect, it } from 'vitest';
import { messageOf, text } from '@dsh-workbench/shared/host-internal/guards';
import { asNumber, boxOf, numberOr, numberParamOf, textParamOf } from '../tools/tool-params';

describe('工具入参取值：只认能用的值', () => {
  it('★ boxOf：对象原样，null / 数组 / 标量给空对象', () => {
    expect(boxOf({ a: 1 })).toEqual({ a: 1 });
    expect(boxOf(null)).toEqual({});
    expect(boxOf([1, 2])).toEqual({});
    expect(boxOf('x')).toEqual({});
    expect(boxOf(undefined)).toEqual({});
  });

  it('★ text：去空白；空串 / 非串落空串', () => {
    expect(text('  hi  ')).toBe('hi');
    expect(text('   ')).toBe('');
    expect(text(3)).toBe('');
    expect(text(undefined)).toBe('');
  });

  it('★ numberOr：只收有限数字，不把 "3" 换成 3', () => {
    expect(numberOr(3)).toBe(3);
    expect(numberOr(0)).toBe(0);
    expect(numberOr(Number.NaN)).toBeUndefined();
    expect(numberOr(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(numberOr('3')).toBeUndefined();
  });

  it('★ asNumber：有限数字原样，数字字符串也认；空串与非数落空', () => {
    expect(asNumber(3)).toBe(3);
    expect(asNumber('3.5')).toBe(3.5);
    expect(asNumber('  ')).toBeUndefined();
    expect(asNumber('abc')).toBeUndefined();
  });

  it('★ messageOf：Error 取 message，其余转字符串', () => {
    expect(messageOf(new Error('boom'))).toBe('boom');
    expect(messageOf('plain')).toBe('plain');
    expect(messageOf(7)).toBe('7');
  });

  it('★ 参数说明：类型与描述原样带出', () => {
    expect(textParamOf('文件名')).toEqual({ type: 'string', description: '文件名' });
    expect(numberParamOf('行数')).toEqual({ type: 'number', description: '行数' });
  });
});
