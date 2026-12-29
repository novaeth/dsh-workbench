import { describe, expect, it } from 'vitest';
import { blockerHintOf, blockerOfCode, dataErrorCodeOfFailure } from '../failure-facts';

describe('failure-facts', () => {
  it('阻断码按 shared 的口径归类：认证与权限的常见后缀都认', () => {
    expect(blockerOfCode('AUTH_REQUIRED')).toBe('auth-required');
    expect(blockerOfCode('TOKEN_EXPIRED')).toBe('auth-required');
    expect(blockerOfCode('SESSION_TOKEN_EXPIRED')).toBe('auth-required');
    expect(blockerOfCode('FORBIDDEN')).toBe('permission-denied');
    expect(blockerOfCode('EACCES')).toBe('permission-denied');
    expect(blockerOfCode('FS_EACCES')).toBe('permission-denied');
    expect(blockerOfCode('NOPE')).toBeUndefined();
  });

  it('阻断类别给固定提示', () => {
    expect(blockerHintOf('auth-required')).toBe('去登录一次，再重试');
    expect(blockerHintOf('permission-denied')).toBe('这个账号没有权限');
  });

  it('失败码到 DataError 码只映射一次', () => {
    expect(dataErrorCodeOfFailure('auth-required')).toBe('auth');
    expect(dataErrorCodeOfFailure('permission-denied')).toBe('permission-denied');
    expect(dataErrorCodeOfFailure('cli-timeout')).toBe('timeout');
    expect(dataErrorCodeOfFailure('cli-bad-output')).toBe('parse');
    expect(dataErrorCodeOfFailure('cli-unclassified')).toBe('command');
  });
});
