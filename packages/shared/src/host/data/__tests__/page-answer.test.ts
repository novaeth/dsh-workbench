import { describe, expect, it } from 'vitest';
import { pageErrorOf, readPageAnswer } from '../page-answer.js';

describe('页面结果信封', () => {
  it('ok + data / text 解出成功值，data 优先于 text', () => {
    expect(readPageAnswer({ ok: true, data: { n: 1 } })).toEqual({ ok: true, data: { n: 1 } });
    expect(readPageAnswer({ ok: true, text: '<rss />' })).toEqual({ ok: true, data: '<rss />' });
    expect(readPageAnswer({ ok: true, data: 1, text: '<rss />' })).toEqual({ ok: true, data: 1 });
  });

  it('value 按 successKeys 取，也认默认的成功键', () => {
    expect(readPageAnswer({ ok: true, value: 'abc' }, { successKeys: ['value'] })).toEqual({
      ok: true,
      data: 'abc',
    });
    expect(readPageAnswer({ ok: true, value: 'abc' }, { successKeys: ['data', 'text'] })).toEqual({
      ok: false,
      pageCode: '',
    });
    expect(readPageAnswer({ ok: true, value: 'abc' })).toEqual({ ok: true, data: 'abc' });
  });

  it('ok 为 true 但缺成功字段、非对象输入都按失败读', () => {
    expect(readPageAnswer({ ok: true })).toEqual({ ok: false, pageCode: '' });
    expect(readPageAnswer(undefined)).toEqual({ ok: false, pageCode: '' });
    expect(readPageAnswer('x', { defaultPageCode: 'shape' })).toEqual({
      ok: false,
      pageCode: 'shape',
    });
  });

  it('失败信封读出码、消息与 hint，缺省走默认码', () => {
    expect(readPageAnswer({ ok: false, code: 'http-503', message: '炸了', hint: '稍后重试' })).toEqual({
      ok: false,
      pageCode: 'http-503',
      message: '炸了',
      hint: '稍后重试',
    });
    expect(readPageAnswer({ ok: false })).toEqual({ ok: false, pageCode: '' });
    expect(readPageAnswer({ ok: false }, { defaultPageCode: 'shape' })).toEqual({
      ok: false,
      pageCode: 'shape',
    });
    expect(readPageAnswer({ ok: false, code: '' }, { defaultPageCode: 'shape' })).toEqual({
      ok: false,
      pageCode: '',
    });
    expect(readPageAnswer({ ok: false, code: 'x', message: '', hint: '' })).toEqual({
      ok: false,
      pageCode: 'x',
    });
    expect(readPageAnswer({ ok: false, code: 'x', hint: '重试' }, { includeHint: false })).toEqual({
      ok: false,
      pageCode: 'x',
    });
  });
});

describe('页面失败组装成 DataError', () => {
  it('调用 pageFailureOf，合并默认消息与 hint', () => {
    const answer = readPageAnswer({ ok: false, code: 'not-logged-in', message: '登录超时', hint: '重新登录' });
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(pageErrorOf(answer, { loginUrl: 'https://x.test/login', defaultMessage: '读不到' })).toEqual({
      code: 'auth',
      pageCode: 'not-logged-in',
      helpUrl: 'https://x.test/login',
      message: '登录超时',
      hint: '重新登录',
    });
    expect(pageErrorOf({ ok: false, pageCode: 'http-503' }, { defaultMessage: '读不到（http-503）' })).toEqual({
      code: 'http',
      status: 503,
      pageCode: 'http-503',
      message: '读不到（http-503）',
    });
  });

  it('页面码为空时用默认码，默认消息始终兜底', () => {
    expect(
      pageErrorOf({ ok: false, pageCode: '' }, { defaultMessage: '这一步没读成', defaultPageCode: 'shape' }),
    ).toEqual({ code: 'parse', pageCode: 'shape', message: '这一步没读成' });
  });
});
