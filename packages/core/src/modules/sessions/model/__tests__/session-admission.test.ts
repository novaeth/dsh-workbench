import { describe, expect, it } from 'vitest';
import { sessionAdmittedOf } from '../session-admission';

describe('会话准入：一条会话能否出现在列表里', () => {
  it('★ 归档与子代理一定不出现', () => {
    expect(sessionAdmittedOf({ origin: undefined, blank: false, archived: true })).toBe(false);
    expect(sessionAdmittedOf({ origin: 'subagent', blank: false })).toBe(false);
    expect(sessionAdmittedOf({ origin: 'subagent', blank: true, current: true, engaged: true })).toBe(false);
  });

  it('★ 普通会话按来源放行，空白会话只在当前或已知活跃时出现', () => {
    expect(sessionAdmittedOf({ origin: undefined, blank: false })).toBe(true);
    expect(sessionAdmittedOf({ origin: 'side', blank: false })).toBe(true);
    expect(sessionAdmittedOf({ origin: undefined, blank: true })).toBe(false);
    expect(sessionAdmittedOf({ origin: undefined, blank: true, current: true })).toBe(true);
    expect(sessionAdmittedOf({ origin: undefined, blank: true, engaged: true })).toBe(true);
    expect(sessionAdmittedOf({ origin: undefined, blank: true, archived: true, current: true, engaged: true })).toBe(false);
  });
});
