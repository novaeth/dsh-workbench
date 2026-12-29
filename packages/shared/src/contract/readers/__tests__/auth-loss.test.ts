import { describe, expect, it } from 'vitest';
import { authLossProblemsOf, normalizeAuthLossOf, primitiveValueOf } from '../auth-loss.js';

describe('AuthLoss 形状校验', () => {
  it('合法形状通过：equals / in / messagePath', () => {
    expect(authLossProblemsOf('authLoss', { path: 'errorCode', equals: '002', messagePath: 'msg' })).toEqual([]);
    expect(authLossProblemsOf('authLoss', { path: 'code', in: [1, 'x', null] })).toEqual([]);
    expect(authLossProblemsOf('authLoss', { path: 'code', equals: null })).toEqual([]);
  });

  it('字段级问题带 path，规则一处判', () => {
    const problems = authLossProblemsOf('authLoss', {
      path: '',
      equals: {}, 
      in: 'abc',
      messagePath: ' ',
      extra: true,
    });
    const text = problems.map((one) => `${one.path} ${one.problem}`).join(' | ');
    expect(text).toContain('authLoss.path authLoss.path 不能为空');
    expect(text).toContain('authLoss.equals authLoss.equals 只支持');
    expect(text).toContain('authLoss.in authLoss.in 要是数组');
    expect(text).toContain('authLoss.messagePath authLoss.messagePath 不能为空');
    expect(text).toContain('authLoss 里有不认的键');
  });

  it('equals 与 in 互斥，且至少一个', () => {
    expect(authLossProblemsOf('authLoss', { path: 'code' })).toMatchObject([
      { path: 'authLoss', problem: 'authLoss 的 equals 或 in 至少给一个' },
    ]);
    expect(authLossProblemsOf('authLoss', { path: 'code', equals: 1, in: [1] })).toMatchObject([
      { path: 'authLoss', problem: 'authLoss 的 equals 与 in 只给一个' },
    ]);
  });

  it('非对象直接判问题', () => {
    expect(authLossProblemsOf('authLoss', null)).toEqual([{ path: 'authLoss', problem: 'authLoss 要是对象' }]);
  });

  it('primitiveValueOf 只认字符串 / 数字 / 布尔 / null', () => {
    for (const value of ['x', 1, true, null]) expect(primitiveValueOf(value)).toBe(true);
    for (const value of [{}, [], undefined]) expect(primitiveValueOf(value)).toBe(false);
  });

  it('归一化只 trim path / messagePath，并复制 in', () => {
    const input = { path: ' code ', equals: 1, in: [1], messagePath: ' msg ' };
    const normalized = normalizeAuthLossOf(input);
    expect(normalized).toEqual({ path: 'code', equals: 1, in: [1], messagePath: 'msg' });
    expect(normalized.in).not.toBe(input.in);
  });
});
