import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { RequestPlan, RequestRecipe } from '../../../contract/readers/data.js';
import { planProblemOf, planResultsOf, scriptOfPlan } from '../data-plan.js';
import {
  manyPageScriptOf,
  planPageScriptOf,
  requestProblemOf,
  singlePageScriptOf,
} from '../page-probe-runtime.js';
import { recipeProblemOf } from '../recipe-rules.js';
import { scriptOf } from '../recipe.js';

interface RecordedInit {
  readonly method?: string;
  readonly credentials?: string;
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
  readonly signal?: unknown;
}

interface SandboxResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly redirected?: boolean;
  readonly url?: string;
  text(): Promise<string>;
  blob?(): Promise<{ readonly size: number; readonly type?: string; arrayBuffer(): Promise<ArrayBuffer> }>;
}

interface SingleResult {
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

interface PlanPageResult {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
  readonly steps?: Record<
    string,
    {
      readonly ok: boolean;
      readonly value?: unknown;
      readonly raw?: unknown;
      readonly code?: string;
      readonly message?: string;
      readonly elapsedMs?: number;
    }
  >;
}

interface RunOptions {
  readonly origin?: string;
  readonly fetch?: (url: string, init: RecordedInit) => SandboxResponse | Promise<SandboxResponse>;
  readonly globals?: Record<string, unknown>;
  readonly domParser?: new () => { parseFromString: (text: string) => unknown };
}

async function run(
  script: string,
  options: RunOptions = {},
): Promise<{ readonly result: SingleResult & PlanPageResult; readonly calls: Array<{ readonly url: string; readonly init: RecordedInit }> }> {
  const calls: Array<{ readonly url: string; readonly init: RecordedInit }> = [];
  const sandbox: Record<string, unknown> = {
    location: { origin: options.origin ?? 'https://oa.example.com' },
    URL,
    URLSearchParams,
    Response,
    TextEncoder,
    AbortSignal,
    console,
    btoa: (value: string) => Buffer.from(value, 'binary').toString('base64'),
    fetch: async (input: string | URL, init: RecordedInit = {}) => {
      const url = String(input);
      calls.push({ url, init });
      if (options.fetch !== undefined) return options.fetch(url, init);
      return new Response(JSON.stringify({}), { status: 200 });
    },
    ...(options.globals ?? {}),
  };
  if (options.domParser !== undefined) sandbox['DOMParser'] = options.domParser;
  const result = (await runInNewContext(script, sandbox)) as SingleResult & PlanPageResult;
  return { result, calls };
}

function jsonResponse(value: unknown, status = 200): SandboxResponse {
  return new Response(JSON.stringify(value), { status });
}

function textResponse(text: string, status = 200): SandboxResponse {
  return new Response(text, { status });
}

function redirectResponse(body: string, url: string, status = 200): SandboxResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    redirected: true,
    url,
    text: async () => body,
  };
}

const origin = 'https://oa.example.com';

describe('requestProblemOf · 共享校验', () => {
  it('recipe 严格规则：裸 origin、path 以 / 开头且不带查询、允许同源绝对 URL、GET 不带 body', () => {
    const recipe = (value: Record<string, unknown>) =>
      requestProblemOf({ origin, request: { method: 'GET', path: '/a' }, ...value }, { mode: 'recipe' });
    expect(recipe({ origin: 'https://oa.example.com/' })).toContain('origin');
    expect(recipe({ request: { method: 'GET', path: 'api/list' } })).toContain('/');
    expect(recipe({ request: { method: 'GET', path: '/x?a=1' } })).toContain('查询');
    expect(recipe({ request: { method: 'GET', path: '//evil.test/a' } })).toContain('协议相对');
    expect(recipe({ request: { method: 'GET', path: '/a\\b' } })).toContain('反斜杠');
    expect(recipe({ request: { method: 'GET', path: 'https://other.example.com/a' } })).toContain('同源');
    expect(recipe({ request: { method: 'GET', path: 'https://oa.example.com/a' } })).toBeUndefined();
    expect(recipe({ request: { method: 'GET', path: '/a', body: { x: 1 } } })).toContain('GET');
    expect(recipe({ request: { method: 'POST', path: '/a', contentType: 'form', body: { n: 1 } } })).toContain('字符串');
    expect(requestProblemOf({ method: 'GET', path: '/a' }, { mode: 'recipe', origin })).toContain('request 要是对象');
    expect(
      requestProblemOf({ method: 'GET', path: 'https://oa.example.com/a' }, { mode: 'recipe', origin }),
    ).toContain('request 要是对象');
    expect(
      requestProblemOf({ request: { method: 'GET', path: '/a' } }, { mode: 'recipe', origin: 'https://oa.example.com/' }),
    ).toContain('origin');
  });

  it('call 模式只校验给到的字段', () => {
    const context = { mode: 'call' as const, origin, method: 'GET', contentType: 'json' };
    expect(requestProblemOf({}, context)).toBeUndefined();
    expect(requestProblemOf({ query: { a: '1' } }, context)).toBeUndefined();
    expect(requestProblemOf({ path: '/a?b=1' }, context)).toContain('查询');
    expect(requestProblemOf({ headers: { cookie: 'a=b' } }, context)).toContain('auth.place');
    expect(requestProblemOf({ body: { a: 1 } }, context)).toContain('GET');
  });

  it('plan-step 仍校验 repeat / while / html / bytes 规则', () => {
    const context = { mode: 'plan-step' as const, origin, names: new Set<string>() };
    const step = (extra: Record<string, unknown>) =>
      requestProblemOf({ name: 'a', request: { method: 'GET', path: '/a' }, ...extra }, context);
    expect(step({ repeat: { over: '1..2' }, while: { path: 'hasNext', equals: true } })).toContain('只能给一个');
    expect(step({ response: { kind: 'html' } })).toContain('selector');
    expect(step({ response: { kind: 'json', saveAs: 'attachment' } })).toContain('bytes');
    expect(step({ response: { kind: 'bytes', saveAs: 'attachment' } })).toBeUndefined();
    expect(step({ repeat: { over: '{{item}}' } })).toContain('循环还没开始');
    expect(requestProblemOf({ name: 'page', request: { method: 'GET', path: '/a' } }, context)).toContain('内置');
    expect(
      requestProblemOf(
        { name: 'a', request: { method: 'GET', path: '/a' } },
        { mode: 'plan-step', origin, names: new Set(['a']) },
      ),
    ).toContain('重复');
  });

  it('计划收严格规则：尾斜杠 origin、path、GET body 都拒，同源绝对 URL 收', () => {
    const plan = (steps: RequestPlan['steps'], plannedOrigin = origin): RequestPlan => ({ origin: plannedOrigin, steps });
    expect(planProblemOf(plan([{ name: 'a', request: { method: 'GET', path: '/a' } }], 'https://oa.example.com/')).some((one) => one.path === 'origin')).toBe(true);
    expect(planProblemOf(plan([{ name: 'a', request: { method: 'GET', path: 'api/list' } }])).some((one) => one.path === 'steps[0].request.path')).toBe(true);
    expect(planProblemOf(plan([{ name: 'a', request: { method: 'GET', path: '/x?a=1' } }])).some((one) => one.path === 'steps[0].request.path')).toBe(true);
    expect(planProblemOf(plan([{ name: 'a', request: { method: 'GET', path: '/x', body: { a: 1 } } }])).some((one) => one.problem.includes('GET'))).toBe(true);
    expect(planProblemOf(plan([{ name: 'a', request: { method: 'GET', path: 'https://oa.example.com/x' } }]))).toEqual([]);
    expect(planProblemOf(plan([{ name: 'a', request: { method: 'GET', path: 'https://other.example.com/x' } }])).some((one) => one.problem.includes('同源'))).toBe(true);
  });

  it('入口校验错误前缀保持：配方单串，计划带路径', () => {
    const badRecipe: RequestRecipe = { origin, request: { method: 'GET', path: 'api/list' } };
    expect(recipeProblemOf(badRecipe)).toMatch(/^request\.path/);
    expect(() => scriptOf(badRecipe)).toThrow(/^request\.path/);
    const badPlan: RequestPlan = { origin, steps: [{ name: 'a', request: { method: 'GET', path: 'api/list' } }] };
    expect(() => scriptOfPlan(badPlan)).toThrow(/^steps\[0\]\.request\.path:/);
  });
});

describe('singlePageScriptOf · 页面侧运行时', () => {
  const descriptor = (extra: Record<string, unknown> = {}) => ({
    origin,
    method: 'GET',
    path: '/api/list',
    response: { kind: 'json' as const, path: 'data' },
    ...extra,
  });

  it('同源校验：不在站点不发请求', async () => {
    const { result, calls } = await run(singlePageScriptOf(descriptor()), { origin: 'https://other.example.com' });
    expect(result).toEqual({ ok: false, code: 'not-on-site' });
    expect(calls).toEqual([]);
  });

  it('2xx JSON 按 path 取值；text 直接回文本', async () => {
    const json = await run(singlePageScriptOf(descriptor()), {
      fetch: () => jsonResponse({ data: { list: [1, 2] } }),
    });
    expect(json.result).toEqual({ ok: true, data: { list: [1, 2] } });

    const text = await run(singlePageScriptOf(descriptor({ response: { kind: 'text' } })), {
      fetch: () => textResponse('<rss />'),
    });
    expect(text.result).toEqual({ ok: true, text: '<rss />' });
  });

  it('401 / 403 / 非 2xx 的错误码与文案', async () => {
    const unauthorized = await run(singlePageScriptOf(descriptor()), {
      fetch: () => textResponse('', 401),
    });
    expect(unauthorized.result).toEqual({ ok: false, code: 'not-logged-in', message: 'HTTP 401' });

    const forbidden = await run(singlePageScriptOf(descriptor()), {
      fetch: () => textResponse('no way', 403),
    });
    expect(forbidden.result).toMatchObject({ ok: false, code: 'forbidden' });
    expect(forbidden.result.message).toContain('HTTP 403');

    const failed = await run(singlePageScriptOf(descriptor()), {
      fetch: () => textResponse('boom', 500),
    });
    expect(failed.result).toMatchObject({ ok: false, code: 'http-500' });
    expect(failed.result.message).toContain('HTTP 500');
  });

  it('403 的 authLoss 用完整响应体判定；不命中仍是 forbidden', async () => {
    const withLoss = descriptor({
      authLoss: { path: 'code', equals: '002', messagePath: 'msg' },
      response: { kind: 'json' },
    });
    const body = { code: '002', msg: '登录已过期', pad: 'x'.repeat(4000) };
    const hit = await run(singlePageScriptOf(withLoss), {
      fetch: () => jsonResponse(body, 403),
    });
    expect(hit.result).toEqual({ ok: false, code: 'not-logged-in', message: '登录已过期' });

    const miss = await run(singlePageScriptOf(withLoss), {
      fetch: () => jsonResponse({ code: '000' }, 403),
    });
    expect(miss.result).toMatchObject({ ok: false, code: 'forbidden' });

    const nonJson = await run(singlePageScriptOf(withLoss), {
      fetch: () => textResponse('<html>login</html>', 403),
    });
    expect(nonJson.result).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('跳 /login 判成未登录（text 不再当成功）', async () => {
    const { result } = await run(singlePageScriptOf(descriptor({ response: { kind: 'text' } })), {
      fetch: () => redirectResponse('<html>login</html>', 'https://oa.example.com/login'),
    });
    expect(result).toMatchObject({ ok: false, code: 'not-logged-in', message: '跳到了登录页' });
  });

  it('空 2xx body 成功为 null；非 JSON 报 shape；缺 path 报 path-missing', async () => {
    const empty = await run(singlePageScriptOf(descriptor()), {
      fetch: () => new Response(null, { status: 204 }),
    });
    expect(empty.result).toEqual({ ok: true, data: null });

    const shape = await run(singlePageScriptOf(descriptor()), {
      fetch: () => textResponse('<html>login</html>'),
    });
    expect(shape.result).toMatchObject({ ok: false, code: 'shape' });

    const missing = await run(singlePageScriptOf(descriptor()), {
      fetch: () => jsonResponse({ other: 1 }),
    });
    expect(missing.result).toMatchObject({ ok: false, code: 'path-missing' });

    const notJson = await run(singlePageScriptOf(descriptor({ response: { kind: 'json' } })), {
      fetch: () => textResponse('not json'),
    });
    expect(notJson.result).toMatchObject({ ok: false, code: 'shape' });
  });

  it('maxBytes 缺省 2,000,000，超限文案统一', async () => {
    const big = await run(singlePageScriptOf(descriptor({ response: { kind: 'text' } })), {
      fetch: () => textResponse('x'.repeat(2_000_001)),
    });
    expect(big.result).toMatchObject({
      ok: false,
      code: 'too-large',
      message: '响应超过 2000000 字节',
    });

    const small = await run(singlePageScriptOf(descriptor({ response: { kind: 'text', maxBytes: 3 } })), {
      fetch: () => textResponse('too long'),
    });
    expect(small.result).toMatchObject({
      ok: false,
      code: 'too-large',
      message: '响应超过 3 字节',
    });
  });

  it('fetch 抛错报 fetch-failed', async () => {
    const { result } = await run(singlePageScriptOf(descriptor()), {
      fetch: () => Promise.reject(new Error('network down')),
    });
    expect(result).toMatchObject({ ok: false, code: 'fetch-failed' });
  });

  it('请求体与 content-type 取配方语义', async () => {
    const noBody = await run(
      singlePageScriptOf(descriptor({ method: 'POST', response: { kind: 'json' } })),
      { fetch: () => jsonResponse({}) },
    );
    expect(noBody.calls[0]?.init.body).toBeUndefined();
    expect(noBody.calls[0]?.init.headers).toEqual({});

    const jsonBody = await run(
      singlePageScriptOf(
        descriptor({ method: 'POST', body: { a: 1 }, response: { kind: 'json' } }),
      ),
      { fetch: () => jsonResponse({}) },
    );
    expect(jsonBody.calls[0]?.init.body).toBe('{"a":1}');
    expect(jsonBody.calls[0]?.init.headers).toEqual({ 'content-type': 'application/json' });

    const formBody = await run(
      singlePageScriptOf(
        descriptor({
          method: 'POST',
          contentType: 'form',
          body: { a: '1' },
          response: { kind: 'json' },
        }),
      ),
      { fetch: () => jsonResponse({}) },
    );
    expect(String(formBody.calls[0]?.init.body)).toBe('a=1');
    expect(formBody.calls[0]?.init.headers).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
    expect(formBody.calls[0]?.init.headers).not.toHaveProperty('X-Requested-With');
  });
});

describe('manyPageScriptOf · 页面侧运行时', () => {
  const request = (name: string, path: string, response: { kind: 'json' | 'text'; path?: string } = { kind: 'json' }) => ({
    name,
    origin,
    method: 'GET',
    path,
    response,
  });

  it('并发取多条，各格分别成败；text / 空体 / 状态码统一', async () => {
    const script = manyPageScriptOf([
      request('a', '/a'),
      request('b', '/b', { kind: 'text' }),
      request('empty', '/empty'),
      request('bad', '/bad'),
    ]);
    const { result } = await run(script, {
      fetch: (url) => {
        if (url.endsWith('/a')) return jsonResponse({ v: 1 });
        if (url.endsWith('/b')) return textResponse('<rss />');
        if (url.endsWith('/empty')) return new Response(null, { status: 204 });
        return textResponse('nope', 404);
      },
    });
    expect(result.ok).toBe(true);
    expect(result.results?.['a']).toEqual({ ok: true, data: { v: 1 } });
    expect(result.results?.['b']).toEqual({ ok: true, text: '<rss />' });
    expect(result.results?.['empty']).toEqual({ ok: true, data: null });
    expect(result.results?.['bad']).toMatchObject({ ok: false, code: 'http-404' });
    expect(result.results?.['bad']?.message).toContain('HTTP 404');
  });

  it('authLoss 命中只让命中那格未登录；跳 /login 也判未登录', async () => {
    const script = manyPageScriptOf(
      [request('hit', '/hit'), request('login', '/login'), request('fine', '/fine')],
      { origin, authLoss: { path: 'code', equals: '002', messagePath: 'msg' } },
    );
    const { result } = await run(script, {
      fetch: (url) => {
        if (url.endsWith('/hit')) return jsonResponse({ code: '002', msg: '请重新登录', pad: 'x'.repeat(4000) }, 403);
        if (url.endsWith('/login')) return redirectResponse('{}', 'https://oa.example.com/login');
        return jsonResponse({ ok: 1 });
      },
    });
    expect(result.results?.['hit']).toEqual({ ok: false, code: 'not-logged-in', message: '请重新登录' });
    expect(result.results?.['login']).toMatchObject({ ok: false, code: 'not-logged-in', message: '跳到了登录页' });
    expect(result.results?.['fine']).toEqual({ ok: true, data: { ok: 1 } });
  });

  it('不在站点整份失败，不发请求', async () => {
    const { result, calls } = await run(manyPageScriptOf([request('a', '/a')]), {
      origin: 'https://other.example.com',
    });
    expect(result).toEqual({ ok: false, code: 'not-on-site' });
    expect(calls).toEqual([]);
  });
});

describe('planPageScriptOf · 页面侧运行时', () => {
  const step = (
    name: string,
    request: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ): RequestPlan['steps'][number] =>
    ({
      name,
      request: { method: 'GET', path: '/api/x', ...request },
      ...extra,
    }) as RequestPlan['steps'][number];

  const plan = (steps: RequestPlan['steps'], extra: Partial<RequestPlan> = {}): RequestPlan => ({
    origin,
    steps,
    ...extra,
  });

  it('顺序执行并替换引用；带 elapsedMs', async () => {
    const requestPlan = plan([
      step('key', { method: 'POST', path: '/api/key' }, { response: { kind: 'json', path: 'key' } }),
      step('rows', { method: 'POST', path: '/api/rows', body: { key: '{{key}}' } }, { response: { kind: 'json' } }),
    ]);
    const { result, calls } = await run(planPageScriptOf(requestPlan), {
      fetch: (url) => {
        if (url.endsWith('/api/key')) return jsonResponse({ key: 'abc' });
        return jsonResponse({ ok: true });
      },
    });
    expect(result.ok).toBe(true);
    expect(result.steps?.['key']).toMatchObject({ ok: true, value: 'abc' });
    expect(result.steps?.['rows']).toMatchObject({ ok: true, value: { ok: true } });
    expect(typeof result.steps?.['rows']?.elapsedMs).toBe('number');
    expect(calls[1]?.init.body).toBe('{"key":"abc"}');
    expect(calls[1]?.init.headers).toEqual({ 'content-type': 'application/json' });
  });

  it('失败即停，后面的步骤不跑（由消费端标 skipped）', async () => {
    const requestPlan = plan([step('a', { path: '/a' }), step('b', { path: '/b' })]);
    const { result, calls } = await run(planPageScriptOf(requestPlan), {
      fetch: (url) => (url.endsWith('/a') ? textResponse('boom', 500) : jsonResponse({})),
    });
    expect(result.steps?.['a']).toMatchObject({ ok: false, code: 'http-500', message: 'HTTP 500 boom' });
    expect(result.steps?.['b']).toBeUndefined();
    expect(calls).toHaveLength(1);
    const mapped = planResultsOf(result, ['a', 'b']);
    expect(mapped['b']).toMatchObject({ ok: false, error: { code: 'skipped' } });
    expect(mapped['a']).toMatchObject({ ok: false, error: { code: 'http', status: 500, pageCode: 'http-500' } });
  });

  it('空 2xx body 为 null；缺 path 报 path-missing；非 JSON 报 shape', async () => {
    const empty = await run(planPageScriptOf(plan([step('write', { method: 'POST', path: '/w' })])), {
      fetch: () => new Response(null, { status: 204 }),
    });
    expect(empty.result.steps?.['write']).toMatchObject({ ok: true, value: null });

    const missing = await run(
      planPageScriptOf(plan([step('x', { path: '/x' }, { response: { kind: 'json', path: 'data.list' } })])),
      { fetch: () => jsonResponse({ data: {} }) },
    );
    expect(missing.result.steps?.['x']).toMatchObject({ ok: false, code: 'path-missing' });

    const shape = await run(
      planPageScriptOf(plan([step('x', { path: '/x' }, { response: { kind: 'json' } })])),
      { fetch: () => textResponse('not json') },
    );
    expect(shape.result.steps?.['x']).toMatchObject({ ok: false, code: 'shape' });
  });

  it('403 authLoss 用全文命中、命中即未登录；无 authLoss 归 forbidden', async () => {
    const body = { code: '002', msg: '登录已过期', pad: 'x'.repeat(4000) };
    const withLoss = await run(
      planPageScriptOf(plan([step('rows', { path: '/rows' })], { authLoss: { path: 'code', equals: '002', messagePath: 'msg' } })),
      { fetch: () => jsonResponse(body, 403) },
    );
    expect(withLoss.result.steps?.['rows']).toEqual({
      ok: false,
      code: 'not-logged-in',
      message: '登录已过期',
      elapsedMs: expect.any(Number),
    });

    const plain = await run(planPageScriptOf(plan([step('rows', { path: '/rows' })])), {
      fetch: () => jsonResponse({ code: '002' }, 403),
    });
    expect(plain.result.steps?.['rows']).toMatchObject({ ok: false, code: 'forbidden' });
    expect(plain.result.steps?.['rows']?.message).toContain('HTTP 403');
  });

  it('跳 /login 判未登录；401 文案统一', async () => {
    const login = await run(planPageScriptOf(plan([step('rows', { path: '/rows' })])), {
      fetch: () => redirectResponse('{}', 'https://oa.example.com/login'),
    });
    expect(login.result.steps?.['rows']).toMatchObject({ ok: false, code: 'not-logged-in', message: '跳到了登录页' });

    const unauthorized = await run(planPageScriptOf(plan([step('rows', { path: '/rows' })])), {
      fetch: () => textResponse('', 401),
    });
    expect(unauthorized.result.steps?.['rows']).toMatchObject({
      ok: false,
      code: 'not-logged-in',
      message: 'HTTP 401',
    });
  });

  it('body / content-type 取配方语义：无 body 的 POST 不带 body、不补头；form 不加 X-Requested-With', async () => {
    const requestPlan = plan([
      step('plain', { method: 'POST', path: '/plain' }),
      step('json', { method: 'POST', path: '/json', body: { a: 1 } }),
      step('form', { method: 'POST', path: '/form', contentType: 'form', body: { a: '1', b: '2' } }),
    ]);
    const { result, calls } = await run(planPageScriptOf(requestPlan), {
      fetch: () => jsonResponse({}),
    });
    expect(result.ok).toBe(true);
    expect(calls[0]?.init.body).toBeUndefined();
    expect(calls[0]?.init.headers).toEqual({});
    expect(calls[1]?.init.body).toBe('{"a":1}');
    expect(calls[1]?.init.headers).toEqual({ 'content-type': 'application/json' });
    expect(String(calls[2]?.init.body)).toBe('a=1&b=2');
    expect(calls[2]?.init.headers).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
    expect(calls[2]?.init.headers).not.toHaveProperty('X-Requested-With');
  });

  it('html 用 DOMParser 按 selector / fields 取行', async () => {
    const make = (title: string) => ({
      textContent: ` ${title} `,
      innerHTML: `<td>${title}</td>`,
      querySelector: () => ({ textContent: ` ${title} ` }),
    });
    const parsed = {
      querySelectorAll: (selector: string) => (selector === 'table tr' ? [make('甲'), make('乙')] : []),
    };
    const domParser = class {
      parseFromString(): unknown {
        return parsed;
      }
    };
    const { result } = await run(
      planPageScriptOf(
        plan([step('table', { path: '/table' }, { response: { kind: 'html', selector: 'table tr', fields: { title: 'td' } } })]),
      ),
      { fetch: () => textResponse('<table></table>'), domParser },
    );
    expect(result.steps?.['table']).toMatchObject({
      ok: true,
      value: [
        { title: '甲' },
        { title: '乙' },
      ],
    });
  });

  it('bytes 响应交 base64；超限报 too-large', async () => {
    const { result } = await run(
      planPageScriptOf(
        plan([step('file', { path: '/f' }, { response: { kind: 'bytes', maxBytes: 10 } })]),
      ),
      { fetch: () => new Response('hi', { status: 200 }) },
    );
    expect(result.steps?.['file']).toMatchObject({
      ok: true,
      value: { base64: 'aGk=', size: 2 },
    });

    const big = await run(
      planPageScriptOf(
        plan([step('file', { path: '/f' }, { response: { kind: 'bytes', maxBytes: 1 } })]),
      ),
      { fetch: () => new Response('hi', { status: 200 }) },
    );
    expect(big.result.steps?.['file']).toMatchObject({
      ok: false,
      code: 'too-large',
      message: '响应超过 1 字节',
    });
  });

  it('maxBytes 缺省 2,000,000，超限文案统一', async () => {
    const { result } = await run(
      planPageScriptOf(plan([step('big', { path: '/big' }, { response: { kind: 'text' } })])),
      { fetch: () => textResponse('x'.repeat(2_000_001)) },
    );
    expect(result.steps?.['big']).toMatchObject({
      ok: false,
      code: 'too-large',
      message: '响应超过 2000000 字节',
    });
  });

  it('fetch TimeoutError 归 timeout；deadline 到了不再发请求', async () => {
    const timeout = await run(
      planPageScriptOf(plan([step('a', { path: '/a' }), step('b', { path: '/b' })])),
      { fetch: () => Promise.reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })) },
    );
    expect(timeout.result.steps?.['a']).toMatchObject({ ok: false, code: 'timeout' });
    expect(timeout.result.steps?.['b']).toBeUndefined();

    let tick = 0;
    class FakeDate {
      getTime(): number {
        tick += 600;
        return tick;
      }
    }
    const expired = await run(
      planPageScriptOf(plan([step('a', { path: '/a' })], { timeoutMs: 1000 })),
      { globals: { Date: FakeDate } },
    );
    expect(expired.result.steps?.['a']).toMatchObject({ ok: false, code: 'timeout', message: '读超时' });
    expect(expired.calls).toEqual([]);
  });

  it('prior 里已有的步骤不重跑，后面还能引用', async () => {
    const requestPlan = plan([
      step('key', { path: '/key' }, { response: { kind: 'json' } }),
      step('rows', { method: 'POST', path: '/rows', body: { key: '{{key}}' } }, { response: { kind: 'json' } }),
    ]);
    const { result, calls } = await run(planPageScriptOf(requestPlan, { key: { value: 5 } }), {
      fetch: () => jsonResponse({ ok: true }),
    });
    expect(result.steps?.['key']).toEqual({ ok: true, value: 5, elapsedMs: 0 });
    expect(result.steps?.['rows']).toMatchObject({ ok: true, value: { ok: true } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain('/rows');
    expect(calls[0]?.init.body).toBe('{"key":"5"}');
  });

  it('不在站点整份失败，不发请求', async () => {
    const { result, calls } = await run(planPageScriptOf(plan([step('a', { path: '/a' })])), {
      origin: 'https://other.example.com',
    });
    expect(result).toEqual({ ok: false, code: 'not-on-site' });
    expect(calls).toEqual([]);
  });
});
