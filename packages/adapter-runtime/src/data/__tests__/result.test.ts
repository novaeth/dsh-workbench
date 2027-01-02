import { describe, expect, it } from 'vitest';
import type { BrowserReadResult } from '../../browser/index.js';
import { pageFailureOf } from '@dsh-workbench/shared/host-internal/data';
import { browserFailure } from '../result.js';

function pageFailure(pageCode: string, message: string, loginUrl?: string) {
  return { ok: false as const, error: { ...pageFailureOf(pageCode, loginUrl), message } };
}

describe('result · 页面码归一', () => {
  it('认证码：精确、带后缀、带连字符都归 auth', () => {
    for (const code of [
      'NOT_LOGIN',
      'NOT_LOGGED_IN',
      'AUTH_FAILED',
      'AUTH_REQUIRED',
      'UNAUTHENTICATED',
      'UNAUTHORIZED',
      'TOKEN_EXPIRED',
      'AUTH_UNAUTHORIZED',
      'SESSION_TOKEN_EXPIRED',
      'USER_NOT_LOGIN',
      'not-logged-in',
    ]) {
      expect(pageFailure(code, 'x').error.code).toBe('auth');
    }
  });

  it('权限码：精确、带后缀、HTTP 403 都归 permission-denied', () => {
    for (const code of ['FORBIDDEN', 'PERMISSION_DENIED', 'NO_PERMISSION', 'EACCES', 'FS_EACCES', 'HTTP_403']) {
      expect(pageFailure(code, 'x').error.code).toBe('permission-denied');
    }
  });

  it('browserFailure 用 pageCode 兜底映射，并保留页面码与登录地址', () => {
    const result: BrowserReadResult = {
      ok: false,
      code: 'auth-required',
      at: 1,
      message: '要登录',
      pageCode: 'TOKEN_EXPIRED',
    };
    const failed = browserFailure(result, 'https://x.test/login');
    expect(failed.error).toMatchObject({
      code: 'auth',
      pageCode: 'TOKEN_EXPIRED',
      helpUrl: 'https://x.test/login',
    });
  });

  it('其它码仍按原样归类：超时、取消、HTTP、解析', () => {
    expect(pageFailure('cli-timeout', 'x').error.code).toBe('timeout');
    expect(pageFailure('aborted', 'x').error.code).toBe('aborted');
    expect(pageFailure('http-500', 'x').error).toMatchObject({ code: 'http', status: 500 });
    expect(pageFailure('shape', 'x').error.code).toBe('parse');
    expect(pageFailure('network', 'x').error.code).toBe('browser');
  });

  it('空页面码不补 pageCode 字段，登录地址只跟 auth 走', () => {
    expect(pageFailure('', 'x').error).toEqual({ code: 'browser', message: 'x' });
    expect(pageFailure('AUTH_FAILED', 'x', 'https://x.test/login').error).toEqual({
      code: 'auth',
      pageCode: 'AUTH_FAILED',
      helpUrl: 'https://x.test/login',
      message: 'x',
    });
  });
});
