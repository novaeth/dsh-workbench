import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { CallOverrides, RequestRecipe } from '../../../contract/readers/data.js';
import { describeRecipe, scriptOf, scriptOfMany } from '../recipe.js';
import { callsProblemOf, MAX_RECIPE_CALLS, recipeProblemOf } from '../recipe-rules.js';

const BASE: RequestRecipe = {
  origin: 'https://x.example.com',
  request: { method: 'GET', path: '/api/balance' },
};

interface RecordedInit {
  readonly method?: string;
  readonly credentials?: string;
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
}

interface PageResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly text?: string;
  readonly code?: string;
  readonly message?: string;
  readonly results?: Record<
    string,
    {
      readonly ok: boolean;
      readonly data?: unknown;
      readonly text?: string;
      readonly code?: string;
      readonly message?: string;
    }
  >;
}

interface SandboxOptions {
  readonly origin?: string;
  readonly fetch?: (url: string, init: RecordedInit) => Response | Promise<Response>;
  readonly globals?: Record<string, unknown>;
  readonly document?: {
    readonly cookie?: string;
    readonly querySelector?: (selector: string) => { getAttribute: (name: string) => string | null } | null;
  };
  readonly localStorage?: { getItem: (key: string) => string | null };
  readonly sessionStorage?: { getItem: (key: string) => string | null };
}

async function runScript(
  script: string,
  options: SandboxOptions = {},
): Promise<{ readonly result: PageResult; readonly calls: Array<{ readonly url: string; readonly init: RecordedInit }> }> {
  const calls: Array<{ readonly url: string; readonly init: RecordedInit }> = [];
  const sandbox: Record<string, unknown> = {
    location: { origin: options.origin ?? 'https://x.example.com' },
    URL,
    URLSearchParams,
    Response,
    TextEncoder,
    console,
    fetch: async (input: string | URL, init: RecordedInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      if (options.fetch !== undefined) return options.fetch(url, init);
      return new Response(JSON.stringify({ data: 1 }), { status: 200 });
    },
    ...(options.globals ?? {}),
  };
  if (options.document !== undefined) sandbox['document'] = options.document;
  if (options.localStorage !== undefined) sandbox['localStorage'] = options.localStorage;
  if (options.sessionStorage !== undefined) sandbox['sessionStorage'] = options.sessionStorage;
  const result = (await runInNewContext(script, sandbox)) as PageResult;
  return { result, calls };
}

describe('scriptOf · 配方行为', () => {
  it('公开配方只判 origin 再 fetch，不带 token', async () => {
    const { result, calls } = await runScript(
      scriptOf({ ...BASE, auth: { kind: 'none' } }),
      { fetch: () => new Response(JSON.stringify({ n: 3 }), { status: 200 }) },
    );
    expect(result).toEqual({ ok: true, data: { n: 3 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://x.example.com/api/balance');
    expect(calls[0]?.init.method).toBe('GET');
    expect(calls[0]?.init.credentials).toBe('include');
    expect(calls[0]?.init.headers).toEqual({});
    expect(calls[0]?.init.body).toBeUndefined();
  });

  it('cookie 是默认凭据：不换 token、不加头', async () => {
    const { result, calls } = await runScript(scriptOf(BASE));
    expect(result).toEqual({ ok: true, data: { data: 1 } });
    expect(calls[0]?.init.headers).toEqual({});
  });

  it('bearer-refresh：先 POST 换 token，再放到头里', async () => {
    const recipe: RequestRecipe = {
      ...BASE,
      auth: {
        source: {
          kind: 'endpoint',
          url: '/api/user/auth/refresh',
          method: 'POST',
          body: {},
          path: 'data.access_token',
        },
        place: { in: 'header', name: 'authorization', prefix: 'Bearer ' },
      },
    };
    const { result, calls } = await runScript(scriptOf(recipe), {
      fetch: (url) =>
        url.includes('/api/user/auth/refresh')
          ? new Response(JSON.stringify({ data: { access_token: 'tok' } }), { status: 200 })
          : new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }),
    });
    expect(result).toEqual({ ok: true, data: { data: { ok: true } } });
    expect(calls[0]?.url).toBe('https://x.example.com/api/user/auth/refresh');
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.headers).toEqual({ 'content-type': 'application/json' });
    expect(calls[0]?.init.body).toBe('{}');
    expect(calls[1]?.init.headers).toEqual({ authorization: 'Bearer tok' });
  });

  it('CSRF 从 meta 取，放到头里', async () => {
    const recipe: RequestRecipe = {
      ...BASE,
      auth: { source: { kind: 'meta', name: 'csrf-token' }, place: { in: 'header', name: 'X-CSRF-Token' } },
    };
    const { calls } = await runScript(scriptOf(recipe), {
      document: {
        querySelector: (selector) =>
          selector === 'meta[name="csrf-token"]' ? { getAttribute: () => 'csrf-1' } : null,
      },
    });
    expect(calls[0]?.init.headers).toEqual({ 'X-CSRF-Token': 'csrf-1' });
  });

  it('CSRF 从 cookie 取，先 decodeURIComponent', async () => {
    const recipe: RequestRecipe = {
      ...BASE,
      auth: { source: { kind: 'cookieValue', name: 'XSRF-TOKEN' }, place: { in: 'header', name: 'X-XSRF-TOKEN' } },
    };
    const { calls } = await runScript(scriptOf(recipe), {
      document: { cookie: 'XSRF-TOKEN=a%20b; other=1' },
    });
    expect(calls[0]?.init.headers).toEqual({ 'X-XSRF-TOKEN': 'a b' });
  });

  it('页面全局变量与 storage 两种来源', async () => {
    const globalRecipe: RequestRecipe = {
      ...BASE,
      auth: {
        source: { kind: 'global', path: '__INITIAL_STATE__.token' },
        place: { in: 'header', name: 'authorization', prefix: 'Bearer ' },
      },
    };
    const globalRun = await runScript(scriptOf(globalRecipe), {
      globals: { __INITIAL_STATE__: { token: 'g1' } },
    });
    expect(globalRun.calls[0]?.init.headers).toEqual({ authorization: 'Bearer g1' });

    const storageRecipe: RequestRecipe = {
      ...BASE,
      auth: {
        source: { kind: 'storage', area: 'session', key: 'token', path: 'access_token' },
        place: { in: 'header', name: 'authorization', prefix: 'Bearer ' },
      },
    };
    const storageRun = await runScript(scriptOf(storageRecipe), {
      sessionStorage: { getItem: (key) => (key === 'token' ? JSON.stringify({ access_token: 's1' }) : null) },
    });
    expect(storageRun.calls[0]?.init.headers).toEqual({ authorization: 'Bearer s1' });
  });

  it('token 放 query / body 的两种 place', async () => {
    const queryRecipe: RequestRecipe = {
      ...BASE,
      auth: { source: { kind: 'cookieValue', name: 'sid' }, place: { in: 'query', name: 'token' } },
    };
    const queryRun = await runScript(scriptOf(queryRecipe), { document: { cookie: 'sid=abc' } });
    expect(queryRun.calls[0]?.url).toContain('?token=abc');

    const bodyRecipe: RequestRecipe = {
      ...BASE,
      request: { method: 'POST', path: '/api/do', body: { a: 1 } },
      auth: { source: { kind: 'cookieValue', name: 'sid' }, place: { in: 'body', field: 'meta.token' } },
    };
    const bodyRun = await runScript(scriptOf(bodyRecipe), { document: { cookie: 'sid=abc' } });
    expect(JSON.parse(String(bodyRun.calls[0]?.init.body))).toEqual({ a: 1, meta: { token: 'abc' } });
    expect(bodyRun.calls[0]?.init.headers).toEqual({ 'content-type': 'application/json' });
    expect(bodyRecipe.request.body).toEqual({ a: 1 });
  });

  it('form 请求体编成 URLSearchParams，并补 content-type', async () => {
    const recipe: RequestRecipe = {
      ...BASE,
      request: { method: 'POST', path: '/api/issues', contentType: 'form', body: { title: 'a' } },
      auth: { source: { kind: 'meta', name: 'csrf' }, place: { in: 'body', field: 'csrf' } },
    };
    const { result, calls } = await runScript(scriptOf(recipe), {
      document: { querySelector: () => ({ getAttribute: () => 'csrf-1' }) },
      fetch: () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    expect(result).toEqual({ ok: true, data: { ok: true } });
    expect(String(calls[0]?.init.body)).toBe('title=a&csrf=csrf-1');
    expect(calls[0]?.init.headers).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
  });

  it('response: text 直接回文本；json 带 path 时取那一格', async () => {
    const text = await runScript(scriptOf({ ...BASE, response: { kind: 'text' } }), {
      fetch: () => new Response('<rss />', { status: 200 }),
    });
    expect(text.result).toEqual({ ok: true, text: '<rss />' });

    const json = await runScript(scriptOf({ ...BASE, response: { kind: 'json', path: 'data.list' } }), {
      fetch: () => new Response(JSON.stringify({ data: { list: [1, 2] } }), { status: 200 }),
    });
    expect(json.result).toEqual({ ok: true, data: [1, 2] });
  });

  it('2xx 空响应体成功，值为 null', async () => {
    const { result } = await runScript(scriptOf(BASE), {
      fetch: () => new Response(null, { status: 204 }),
    });
    expect(result).toEqual({ ok: true, data: null });
  });

  it('overrides 合并 query 与 body，不污染配方', async () => {
    const recipe: RequestRecipe = {
      ...BASE,
      request: { method: 'POST', path: '/api/do', query: { a: '1' }, body: { x: 1 } },
    };
    const { calls } = await runScript(scriptOf(recipe, { query: { b: '2' }, body: { x: 2 } }), {
      fetch: () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    expect(calls[0]?.url).toContain('?a=1&b=2');
    expect(calls[0]?.init.body).toBe('{"x":2}');
    expect(recipe.request.body).toEqual({ x: 1 });
  });

  it('JSON 请求体在页面里 stringify，不把对象直接交给 fetch', async () => {
    const { calls } = await runScript(
      scriptOf({ ...BASE, request: { method: 'POST', path: '/api/do', body: { a: 1 } } }),
    );
    expect(calls[0]?.init.body).toBe('{"a":1}');
    expect(calls[0]?.init.headers).toEqual({ 'content-type': 'application/json' });
  });

  it('换登录态那一次请求的 body 也 stringify', async () => {
    const { calls } = await runScript(
      scriptOf({
        ...BASE,
        auth: {
          source: { kind: 'endpoint', url: '/r', method: 'POST', body: { a: 1 }, path: 't' },
          place: { in: 'header', name: 'x-token' },
        },
      }),
      {
        fetch: (url) =>
          url.endsWith('/r')
            ? new Response(JSON.stringify({ t: 'tok' }), { status: 200 })
            : new Response(JSON.stringify({ ok: true }), { status: 200 }),
      },
    );
    expect(calls[0]?.init.body).toBe('{"a":1}');
  });

  it('返回值里不带凭据', async () => {
    const recipe: RequestRecipe = {
      ...BASE,
      auth: { source: { kind: 'global', path: 'token' }, place: { in: 'header', name: 'authorization' } },
    };
    const { result } = await runScript(scriptOf(recipe), {
      globals: { token: 'secret-token' },
      fetch: () => new Response(JSON.stringify({ data: 'ok' }), { status: 200 }),
    });
    expect(result).toEqual({ ok: true, data: { data: 'ok' } });
    expect(JSON.stringify(result)).not.toContain('secret-token');
  });
});

describe('describeRecipe', () => {
  it('回 method / url / body / 凭据位置，不回 token', () => {
    const described = describeRecipe(
      {
        ...BASE,
        request: { method: 'GET', path: '/api/balance', query: { limit: 5 } },
        auth: { source: { kind: 'cookieValue', name: 'sid' }, place: { in: 'header', name: 'authorization', prefix: 'Bearer ' } },
      },
      { query: { limit: 10 } },
    );
    expect(described).toEqual({
      method: 'GET',
      url: 'https://x.example.com/api/balance?limit=10',
      auth: { source: 'cookieValue', place: 'header', name: 'authorization' },
    });
  });

  it('没有 auth 时不出 auth 字段；body 原样回', () => {
    const described = describeRecipe({ ...BASE, request: { method: 'POST', path: '/api/do', body: { a: 1 } } });
    expect(described.body).toEqual({ a: 1 });
    expect(described.auth).toEqual({ source: 'cookie', place: 'cookie' });
  });
});

describe('recipeProblemOf · 校验', () => {
  const bad = (recipe: unknown): string | undefined => recipeProblemOf(recipe);

  it('origin 收站点根：尾斜杠归一，非 http 与空串拒', () => {
    expect(bad({ ...BASE, origin: 'https://x.example.com/' })).toBeUndefined();
    expect(bad({ ...BASE, origin: 'ftp://x.example.com' })).toContain('http');
    expect(bad({ ...BASE, origin: '' })).toContain('origin');
  });

  it('recipe 的 request 必须是对象，扁平形状不接受', () => {
    expect(bad({ origin: BASE.origin, method: 'GET', path: '/a' })).toContain('request 要是对象');
  });

  it('path 不许带查询 / 反斜杠 / 协议相对；绝对地址要同源', () => {
    expect(bad({ ...BASE, request: { method: 'GET', path: '/a?b=1' } })).toContain('查询');
    expect(bad({ ...BASE, request: { method: 'GET', path: '/a\\b' } })).toContain('反斜杠');
    expect(bad({ ...BASE, request: { method: 'GET', path: '//evil.test/a' } })).toContain('协议相对');
    expect(bad({ ...BASE, request: { method: 'GET', path: 'https://evil.test/a' } })).toContain('同源');
    expect(bad({ ...BASE, request: { method: 'GET', path: 'https://x.example.com/a' } })).toBeUndefined();
    expect(bad({ ...BASE, request: { method: 'GET', path: 'api/list' } })).toContain('/');
  });

  it('method / contentType / response.kind 只认枚举', () => {
    expect(bad({ ...BASE, request: { method: 'HEAD', path: '/a' } })).toContain('request.method');
    expect(bad({ ...BASE, request: { method: 'GET', path: '/a', contentType: 'xml' } })).toContain('contentType');
    expect(bad({ ...BASE, response: { kind: 'xml' } })).toContain('response.kind');
  });

  it('凭据头写死 → 红（request.headers 与 overrides 都拦）', () => {
    expect(bad({ ...BASE, request: { method: 'GET', path: '/a', headers: { Authorization: 'Bearer x' } } })).toContain('auth.place');
    expect(() => scriptOf(BASE, { headers: { cookie: 'a=b' } })).toThrow('auth.place');
  });

  it('GET 不带 body；form body 只要字符串', () => {
    expect(bad({ ...BASE, request: { method: 'GET', path: '/a', body: { x: 1 } } })).toContain('GET');
    expect(bad({ ...BASE, request: { method: 'POST', path: '/a', contentType: 'form', body: { x: 1 } } })).toContain('字符串');
  });

  it('auth 的 source / place 成对，且 cookie 来源不能放 header', () => {
    expect(bad({ ...BASE, auth: { source: { kind: 'cookie' } } })).toContain('auth.place');
    expect(
      bad({ ...BASE, auth: { source: { kind: 'cookie' }, place: { in: 'header', name: 'authorization' } } }),
    ).toContain('place.in 要写 cookie');
    expect(
      bad({ ...BASE, auth: { kind: 'none', source: { kind: 'cookie' }, place: { in: 'cookie' } } }),
    ).toContain('source / place');
  });

  it('source 的必填格与枚举', () => {
    expect(bad({ ...BASE, auth: { source: { kind: 'meta' }, place: { in: 'header', name: 'x' } } })).toContain('name');
    expect(bad({ ...BASE, auth: { source: { kind: 'storage', area: 'memory', key: 'k' }, place: { in: 'header', name: 'x' } } })).toContain('area');
    expect(bad({ ...BASE, auth: { source: { kind: 'endpoint', url: '/r', path: '' }, place: { in: 'header', name: 'x' } } })).toContain('path');
    expect(bad({ ...BASE, auth: { source: { kind: 'nope' }, place: { in: 'header', name: 'x' } } })).toContain('kind');
  });

  it('endpoint.url 可以相对，也可以绝对；loginUrl 只收 http(s)', () => {
    expect(
      bad({ ...BASE, auth: { source: { kind: 'endpoint', url: '/r', path: 't' }, place: { in: 'header', name: 'x' } } }),
    ).toBeUndefined();
    expect(
      bad({ ...BASE, auth: { source: { kind: 'endpoint', url: 'https://sso.example.com/r', path: 't' }, place: { in: 'header', name: 'x' } } }),
    ).toBeUndefined();
    expect(bad({ ...BASE, loginUrl: 'javascript:alert(1)' })).toContain('loginUrl');
  });

  it('maxBytes 是正整数且有上限', () => {
    expect(bad({ ...BASE, response: { kind: 'json', maxBytes: 0 } })).toContain('maxBytes');
    expect(bad({ ...BASE, response: { kind: 'json', maxBytes: 9 * 1024 * 1024 } })).toContain('maxBytes');
  });

  it('参数里的引号与反斜杠被 JSON.stringify 转义，不能改脚本结构', async () => {
    const recipe: RequestRecipe = {
      ...BASE,
      request: { method: 'GET', path: '/api/do', headers: { 'x-note': 'a"b\\c' } },
    };
    const { calls } = await runScript(scriptOf(recipe));
    expect(calls[0]?.init.headers).toEqual({ 'x-note': 'a"b\\c' });
  });
});

describe('scriptOfMany · 批量读', () => {
  const BATCH: RequestRecipe = {
    ...BASE,
    auth: {
      source: { kind: 'endpoint', url: '/api/user/auth/refresh', method: 'POST', body: {}, path: 'data.access_token' },
      place: { in: 'header', name: 'authorization', prefix: 'Bearer ' },
    },
    request: { method: 'GET', path: '/api/subscription/self', query: { lang: 'zh' } },
    response: { kind: 'json', path: 'data' },
  };

  it('一次换 token、N 条并发，各自取自己那一格', async () => {
    const { result, calls } = await runScript(
      scriptOfMany(BATCH, {
        wallet: { path: '/api/wallet/balance', response: { path: 'data.balance' } },
        usage: { query: { days: 7 }, headers: { 'x-trace': '1' } },
      }),
      {
        fetch: (url) => {
          if (url.includes('/api/user/auth/refresh')) {
            return new Response(JSON.stringify({ data: { access_token: 'tok' } }), { status: 200 });
          }
          if (url.includes('/api/wallet/balance')) {
            return new Response(JSON.stringify({ data: { balance: 5 } }), { status: 200 });
          }
          return new Response(JSON.stringify({ data: ['u'] }), { status: 200 });
        },
      },
    );
    expect(result.ok).toBe(true);
    expect(result.results?.['wallet']).toEqual({ ok: true, data: 5 });
    expect(result.results?.['usage']).toEqual({ ok: true, data: ['u'] });
    expect(calls.filter((one) => one.url.includes('/api/user/auth/refresh'))).toHaveLength(1);
    const walletCall = calls.find((one) => one.url.includes('/api/wallet/balance'));
    const usageCall = calls.find((one) => one.url.includes('/api/subscription/self'));
    expect(walletCall?.url).toContain('lang=zh');
    expect(usageCall?.url).toContain('lang=zh&days=7');
    expect(walletCall?.init.headers).toEqual({ authorization: 'Bearer tok' });
    expect(usageCall?.init.headers).toEqual({ 'x-trace': '1', authorization: 'Bearer tok' });
  });

  it('没有 token 的批量读不带凭据头', async () => {
    const { result, calls } = await runScript(
      scriptOfMany({ ...BASE, auth: { kind: 'none' } }, { a: { path: '/a' }, b: { path: '/b' } }),
      { fetch: () => new Response(JSON.stringify({ v: 1 }), { status: 200 }) },
    );
    expect(result.results?.['a']).toEqual({ ok: true, data: { v: 1 } });
    expect(calls[0]?.init.headers).toEqual({});
  });

  it('token 放 query 时逐条拼上去', async () => {
    const { result, calls } = await runScript(
      scriptOfMany(
        {
          ...BASE,
          auth: { source: { kind: 'global', path: 'state.token' }, place: { in: 'query', name: 'access_token' } },
        },
        { a: { path: '/a' } },
      ),
      {
        globals: { state: { token: 'g1' } },
        fetch: (url) =>
          url.includes('access_token=g1')
            ? new Response(JSON.stringify({ ok: true }), { status: 200 })
            : new Response('{}', { status: 500 }),
      },
    );
    expect(result.results?.['a']).toEqual({ ok: true, data: { ok: true } });
    expect(calls[0]?.url).toContain('access_token=g1');
  });

  it('一格失败只影响那一格，状态码与文案统一', async () => {
    const { result } = await runScript(
      scriptOfMany({ ...BASE, auth: { kind: 'none' }, response: { kind: 'json' } }, {
        hit: { path: '/hit' },
        fine: { path: '/fine' },
      }),
      {
        fetch: (url) =>
          url.includes('/hit')
            ? new Response('no', { status: 403 })
            : new Response(JSON.stringify({ ok: true }), { status: 200 }),
      },
    );
    expect(result.results?.['hit']).toMatchObject({ ok: false, code: 'forbidden' });
    expect(result.results?.['hit']?.message).toContain('HTTP 403');
    expect(result.results?.['fine']).toEqual({ ok: true, data: { ok: true } });
  });

  it('批量只认 GET，也不带 body 里的凭据', () => {
    expect(() =>
      scriptOfMany({ ...BASE, request: { method: 'POST', path: '/a' } }, { a: {} }),
    ).toThrow('GET');
    expect(() =>
      scriptOfMany(
        { ...BASE, auth: { source: { kind: 'global', path: 't' }, place: { in: 'body', field: 'token' } } },
        { a: {} },
      ),
    ).toThrow('body');
  });
});

describe('callsProblemOf · 批量校验', () => {
  it('calls 要是对象、非空、不超过上限', () => {
    expect(callsProblemOf(BASE, undefined)).toContain('对象');
    expect(callsProblemOf(BASE, {})).toContain('不能为空');
    const many: Record<string, CallOverrides> = {};
    for (let index = 0; index < MAX_RECIPE_CALLS + 1; index += 1) many[`c${index}`] = {};
    expect(callsProblemOf(BASE, many)).toContain('最多');
  });

  it('calls 名要是标识符', () => {
    expect(callsProblemOf(BASE, { 'bad-name': {} })).toContain('标识符');
    expect(callsProblemOf(BASE, { '1bad': {} })).toContain('标识符');
    expect(callsProblemOf(BASE, Object.fromEntries([['__proto__', {}]]))).toContain('标识符');
    expect(callsProblemOf(BASE, { good_1: {} })).toBeUndefined();
  });

  it('每格按 overrides 校验，并带上是哪一条', () => {
    expect(callsProblemOf(BASE, { a: null })).toContain('calls.a');
    expect(callsProblemOf(BASE, { a: { path: '/a?b=1' } })).toContain('查询');
    expect(callsProblemOf(BASE, { a: { path: 'https://evil.test/a' } })).toContain('同源');
    expect(callsProblemOf(BASE, { a: { headers: { 'x-api-key': 'k' } } })).toContain('calls.a');
    expect(callsProblemOf(BASE, { a: { response: { kind: 'xml' } } })).toContain('calls.a');
    expect(callsProblemOf(BASE, { a: { path: '/a' } })).toBeUndefined();
  });
});
