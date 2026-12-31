import { describe, expect, it } from 'vitest';
import { planResponseLiteralOf, responseSpecLiteralOf } from '../page-probe-response.js';
import { singlePageScriptOf } from '../page-probe-script.js';
import { resolvePageRequest } from '../page-request.js';

describe('resolvePageRequest · 页面请求解析单一 owner', () => {
  it('path 与 query 拼成带查询串的 url，缺省值只有一处', () => {
    const resolved = resolvePageRequest({
      origin: 'https://x.test',
      method: 'POST',
      path: '/a/b',
      query: { q: '1', page: 2 },
      headers: { 'x-a': 'b' },
      body: { k: 'v' },
    });
    expect(resolved).toEqual({
      origin: 'https://x.test',
      method: 'POST',
      url: 'https://x.test/a/b?q=1&page=2',
      headers: { 'x-a': 'b' },
      body: { k: 'v' },
      contentType: 'json',
      response: { kind: 'json', path: undefined, maxBytes: 2_000_000 },
      auth: { source: { kind: 'cookie' }, place: { in: 'cookie' } },
    });
  });

  it('url 与 query 同给时 query 并进 url，不静默丢弃', () => {
    const resolved = resolvePageRequest({
      method: 'GET',
      url: 'https://x.test/a?u=1',
      query: { q: '2' },
    });
    expect(resolved.url).toBe('https://x.test/a?u=1&q=2');
    expect(resolved.origin).toBe('https://x.test');
    const script = singlePageScriptOf({
      origin: 'https://x.test',
      method: 'GET',
      url: 'https://x.test/a?u=1',
      query: { q: '2' },
    });
    expect(script).toContain('"https://x.test/a?u=1&q=2"');
  });

  it('默认值来自 defaults，自身字段优先；解析过的请求再解析一次不变', () => {
    const base = resolvePageRequest(
      { path: '/a', query: { q: '1' } },
      {
        origin: 'https://x.test',
        method: 'GET',
        contentType: 'form',
        auth: { kind: 'none' },
      },
    );
    expect(base.method).toBe('GET');
    expect(base.contentType).toBe('form');
    expect(base.auth).toEqual({ kind: 'none' });
    expect(resolvePageRequest(base)).toEqual(base);
  });

  it('响应规格与 plan 字面量共用同一份默认值', () => {
    expect(responseSpecLiteralOf(resolvePageRequest({ method: 'GET', origin: 'https://x.test', path: '/a' }).response)).toBe(
      '{ kind: "json", path: undefined, maxBytes: 2000000 }',
    );
    expect(planResponseLiteralOf({ kind: 'text' })).toBe(
      '{ kind: "text", path: undefined, maxBytes: 2000000, selector: undefined, fields: undefined }',
    );
  });
});
