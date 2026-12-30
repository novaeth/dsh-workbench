import { describe, expect, it } from 'vitest';
import {
  type RecipeCalls,
  type RequestPlan,
  type RequestRecipe,
} from '@dsh-workbench/shared/host-internal/base';
import { scriptOf, scriptOfMany, scriptOfPlan } from '@dsh-workbench/shared/host-internal/data';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { prepareDataOf } from '../data-prepare.js';

const seam = {} as Seam;
const ORIGIN = 'https://x.example.com';

function recipeOf(extra: Partial<RequestRecipe> = {}): RequestRecipe {
  return {
    origin: ORIGIN,
    request: { method: 'GET', path: '/api/balance' },
    response: { kind: 'json', path: 'data' },
    ...extra,
  };
}

function readPlanOf(extra: Partial<RequestPlan> = {}): RequestPlan {
  return {
    origin: ORIGIN,
    steps: [
      { name: 'balance', request: { method: 'GET', path: '/api/balance' }, response: { kind: 'json', path: 'data' } },
    ],
    ...extra,
  };
}

function writePlanOf(extra: Partial<RequestPlan> = {}): RequestPlan {
  return {
    origin: ORIGIN,
    steps: [
      { name: 'create', request: { method: 'POST', path: '/api/create', body: { title: 'x' } } },
    ],
    ...extra,
  };
}

function callsOf(): RecipeCalls {
  return { balance: { path: '/api/balance' }, feed: { path: '/api/feed' } };
}

describe('data-prepare · 非法输入矩阵', () => {
  it('★★ 四个模式同一处缺 origin：消息一致，信封各按自己的形状', () => {
    const expected = { code: 'invalid-request', message: '这条配方只写了 site，没经过宿主解析' };
    const request = prepareDataOf({ mode: 'request', recipe: recipeOf({ origin: '', site: 'x' }), seam });
    expect(request).toEqual({ ok: false, result: { ok: false, error: expected } });

    const many = prepareDataOf({ mode: 'requestMany', recipe: recipeOf({ origin: '', site: 'x' }), calls: callsOf(), seam });
    expect(many).toEqual({
      ok: false,
      result: {
        balance: { ok: false, error: expected },
        feed: { ok: false, error: expected },
      },
    });

    const plan = prepareDataOf({ mode: 'plan', plan: readPlanOf({ origin: '', site: 'x' }), seam });
    expect(plan).toEqual({
      ok: false,
      result: {
        balance: {
          ok: false,
          error: { code: 'invalid-request', message: '这份计划只写了 site，没经过宿主解析' },
        },
      },
    });

    const submitPlan = prepareDataOf({
      mode: 'submitPlan',
      plan: writePlanOf({ origin: '', site: 'x' }),
      idempotencyKey: 'k',
      seam,
    });
    expect(submitPlan).toEqual({
      ok: false,
      result: {
        create: {
          ok: false,
          error: { code: 'invalid-request', message: '这份计划只写了 site，没经过宿主解析' },
        },
      },
    });
  });

  it('★★ 四个模式都要执行缝：消息按读 / 写分开', () => {
    const read = { code: 'invalid-request', message: '没有执行缝，读不了浏览器' };
    expect(prepareDataOf({ mode: 'request', recipe: recipeOf() })).toEqual({
      ok: false,
      result: { ok: false, error: read },
    });
    expect(prepareDataOf({ mode: 'requestMany', recipe: recipeOf(), calls: callsOf() })).toEqual({
      ok: false,
      result: {
        balance: { ok: false, error: read },
        feed: { ok: false, error: read },
      },
    });
    expect(prepareDataOf({ mode: 'plan', plan: readPlanOf() })).toEqual({
      ok: false,
      result: { balance: { ok: false, error: read } },
    });
    expect(prepareDataOf({ mode: 'submitPlan', plan: writePlanOf(), idempotencyKey: 'k' })).toEqual({
      ok: false,
      result: { create: { ok: false, error: { code: 'invalid-request', message: '没有执行缝，写不了' } } },
    });
  });
});

describe('data-prepare · 优先级与限制', () => {
  it('★★ request：配方校验 → origin → 只读 GET → 执行缝', () => {
    const badRecipe = prepareDataOf({
      mode: 'request',
      recipe: recipeOf({ origin: '', site: 'x', request: { method: 'TRACE', path: '/api/x' } }),
    });
    expect(badRecipe).toMatchObject({
      ok: false,
      result: { error: { code: 'invalid-request', message: 'request.method 只认 GET / POST / PUT / PATCH / DELETE' } },
    });

    const noOrigin = prepareDataOf({
      mode: 'request',
      recipe: recipeOf({ origin: '', site: 'x', request: { method: 'POST', path: '/api/x' } }),
    });
    expect(noOrigin).toMatchObject({ ok: false, result: { error: { message: '这条配方只写了 site，没经过宿主解析' } } });

    const write = prepareDataOf({
      mode: 'request',
      recipe: recipeOf({ request: { method: 'POST', path: '/api/x' } }),
    });
    expect(write).toMatchObject({ ok: false, result: { error: { message: 'request 只读 GET；写走 submit' } } });
  });

  it('★ submit：只读 GET 限制不适用，校验走到执行缝', () => {
    const result = prepareDataOf({
      mode: 'submit',
      recipe: recipeOf({ request: { method: 'POST', path: '/api/x', body: { a: 1 } } }),
    });
    expect(result).toMatchObject({ ok: false, result: { error: { message: '没有执行缝，读不了浏览器' } } });
  });

  it('★★ requestMany：calls 校验 → origin → 只读 GET → 执行缝 → 脚本', () => {
    expect(prepareDataOf({ mode: 'requestMany', recipe: recipeOf({ origin: '' }), calls: {} })).toEqual({
      ok: false,
      result: {},
    });

    const badRecipe = prepareDataOf({
      mode: 'requestMany',
      recipe: recipeOf({ request: { method: 'TRACE', path: '/api/x' } }),
      calls: { a: {} },
    });
    expect(badRecipe).toEqual({
      ok: false,
      result: { a: { ok: false, error: { code: 'invalid-request', message: 'request.method 只认 GET / POST / PUT / PATCH / DELETE' } } },
    });

    const write = prepareDataOf({
      mode: 'requestMany',
      recipe: recipeOf({ request: { method: 'POST', path: '/api/x' } }),
      calls: { a: {} },
      seam,
    });
    expect(write).toEqual({
      ok: false,
      result: { a: { ok: false, error: { code: 'invalid-request', message: 'requestMany 只读 GET；写走 submit' } } },
    });

    const bodyCredential = prepareDataOf({
      mode: 'requestMany',
      recipe: recipeOf({
        auth: { source: { kind: 'cookieValue', name: 'sid' }, place: { in: 'body', field: 'csrf' } },
        request: { method: 'GET', path: '/api/x' },
      }),
      calls: { a: {} },
      seam,
    });
    expect(bodyCredential).toEqual({
      ok: false,
      result: { a: { ok: false, error: { code: 'invalid-request', message: '批量读不带 body 里的凭据' } } },
    });
  });

  it('★★ plan：执行缝 → 计划校验 → origin → 脚本', () => {
    const noSeam = prepareDataOf({ mode: 'plan', plan: readPlanOf() });
    expect(noSeam).toEqual({
      ok: false,
      result: { balance: { ok: false, error: { code: 'invalid-request', message: '没有执行缝，读不了浏览器' } } },
    });

    const badStep = prepareDataOf({
      mode: 'plan',
      plan: readPlanOf({
        steps: [{ name: 'a', request: { method: 'TRACE', path: '/api/x' } }],
      }),
      seam,
    });
    expect(badStep).toMatchObject({
      ok: false,
      result: {
        a: {
          error: {
            code: 'invalid-request',
            message: 'steps[0].request.method: request.method 只认 GET / POST / PUT / PATCH / DELETE',
          },
        },
      },
    });
  });

  it('★★ submitPlan：执行缝 → 幂等键 → 计划校验 → origin → 每步限制', () => {
    const noSeam = prepareDataOf({
      mode: 'submitPlan',
      plan: writePlanOf(),
      idempotencyKey: '  ',
    });
    expect(noSeam).toEqual({
      ok: false,
      result: { create: { ok: false, error: { code: 'invalid-request', message: '没有执行缝，写不了' } } },
    });

    const emptyKey = prepareDataOf({
      mode: 'submitPlan',
      plan: writePlanOf({ origin: '' }),
      idempotencyKey: '  ',
      seam,
    });
    expect(emptyKey).toMatchObject({
      ok: false,
      result: { create: { error: { message: 'submitPlan 要一个非空的幂等键' } } },
    });

    const badPlan = prepareDataOf({
      mode: 'submitPlan',
      plan: writePlanOf({
        steps: [{ name: 'a', request: { method: 'TRACE', path: '/api/a' } }],
      }),
      idempotencyKey: '  ',
      seam,
    });
    expect(badPlan).toMatchObject({
      ok: false,
      result: { a: { error: { message: 'submitPlan 要一个非空的幂等键' } } },
    });

    const paged = prepareDataOf({
      mode: 'submitPlan',
      plan: writePlanOf({
        steps: [{ name: 'a', request: { method: 'POST', path: '/api/a' }, repeat: { over: '1..2' } }],
      }),
      idempotencyKey: 'k',
      seam,
    });
    expect(paged).toMatchObject({
      ok: false,
      result: { a: { error: { message: '第 a 步带分页：写计划不支持分页' } } },
    });

    const getStep = prepareDataOf({
      mode: 'submitPlan',
      plan: writePlanOf({
        steps: [{ name: 'a', request: { method: 'GET', path: '/api/a', headers: { 'Idempotency-Key': 'mine' } } }],
      }),
      idempotencyKey: 'k',
      seam,
    });
    expect(getStep).toMatchObject({
      ok: false,
      result: { a: { error: { message: '第 a 步是 GET：写计划只收写请求' } } },
    });

    const ownKey = prepareDataOf({
      mode: 'submitPlan',
      plan: writePlanOf({
        steps: [
          { name: 'a', request: { method: 'POST', path: '/api/a', headers: { 'idempotency-key': 'mine' } } },
          { name: 'b', request: { method: 'GET', path: '/api/b' } },
        ],
      }),
      idempotencyKey: 'k',
      seam,
    });
    expect(ownKey).toMatchObject({
      ok: false,
      result: {
        a: { error: { message: '第 a 步自己带了 Idempotency-Key：交给 submitPlan 的 idempotencyKey 统一加' } },
        b: { error: { message: '第 a 步自己带了 Idempotency-Key：交给 submitPlan 的 idempotencyKey 统一加' } },
      },
    });
  });
});

describe('data-prepare · 准备好的脚本', () => {
  it('★★ request / requestMany / plan 的脚本字节与现有生成器一致', () => {
    const recipe = recipeOf();
    const request = prepareDataOf({ mode: 'request', recipe, seam });
    expect(request.ok).toBe(true);
    if (request.ok) {
      expect(request.seam).toBe(seam);
      expect(request.scriptOf()).toEqual({ ok: true, data: scriptOf(recipe) });
    }

    const calls = callsOf();
    const many = prepareDataOf({ mode: 'requestMany', recipe, calls, seam });
    expect(many.ok).toBe(true);
    if (many.ok) expect(many.script).toBe(scriptOfMany(recipe, calls));

    const plan = readPlanOf();
    const preparedPlan = prepareDataOf({ mode: 'plan', plan, seam });
    expect(preparedPlan.ok).toBe(true);
    if (preparedPlan.ok) expect(preparedPlan.script).toBe(scriptOfPlan(plan));
  });

  it('★★ submit 允许写配方，并生成与 scriptOf 一致的脚本', () => {
    const recipe = recipeOf({ request: { method: 'POST', path: '/api/do', body: { a: 1 } } });
    const prepared = prepareDataOf({ mode: 'submit', recipe, seam });
    expect(prepared.ok).toBe(true);
    if (prepared.ok) expect(prepared.scriptOf()).toEqual({ ok: true, data: scriptOf(recipe) });
  });

  it('★★ submitPlan 返回按步骤生成脚本的入口，失败走 invalid-request', () => {
    const plan = writePlanOf();
    const prepared = prepareDataOf({ mode: 'submitPlan', plan, idempotencyKey: 'k', seam });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.seam).toBe(seam);
    const prior = { first: { value: 'v' } };
    expect(prepared.scriptOf(plan, prior)).toEqual({ ok: true, data: scriptOfPlan(plan, prior) });
    expect(prepared.scriptOf({ ...plan, steps: [] }, prior)).toEqual({
      ok: false,
      error: { code: 'invalid-request', message: 'steps: 至少要有一步' },
    });
  });
});
