import { describe, expect, it } from 'vitest';
import { type DshShell } from '@dsh-workbench/shared/host-internal/base';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { createFakeShell } from '@dsh-workbench/shared/testing';
import { createDataReader } from '../index.js';
import type { RequestPlan, RequestRecipe } from '@dsh-workbench/shared/host-internal/base';

function seamFor(shell: DshShell) {
  return createSeam({ shell, runtimeRoot: '/tmp/wb-seam-test' });
}

const RECIPE: RequestRecipe = {
  origin: 'https://oa.example.com',
  loginUrl: 'https://oa.example.com/',
  request: { method: 'GET', path: '/api/rows' },
  response: { kind: 'json' },
};

const PLAN: RequestPlan = {
  origin: 'https://oa.example.com',
  loginUrl: 'https://oa.example.com/',
  steps: [{ name: 'rows', request: { method: 'GET', path: '/api/rows' } }],
};

function readerOf(page: unknown) {
  const fake = createFakeShell([{ stdout: JSON.stringify({ ok: true, data: JSON.stringify(page) }) }]);
  return createDataReader({ seam: seamFor(fake.shell), channel: false, dialectOf: () => 'flag' });
}

function recipeReader(page: unknown) {
  return readerOf(page);
}

function planReader(pageCode: string) {
  return readerOf({ ok: true, steps: { rows: { ok: false, code: pageCode, message: '读不到' } } });
}

describe('同一个页内码，换一条读路径也得是同一个结论', () => {
  it('★ 缺登录凭据：配方读与读取计划都归 auth，都带登录地址', async () => {
    const page = { ok: false, code: 'auth-failed', message: '页面里没有这个 cookie' };
    const viaRecipe = await recipeReader(page).request(RECIPE);
    const viaPlan = await planReader('auth-failed').plan(PLAN);

    expect(viaRecipe.ok).toBe(false);
    expect(viaPlan['rows']?.ok).toBe(false);
    if (!viaRecipe.ok) {
      expect(viaRecipe.error.code).toBe('auth');
      expect(viaRecipe.error.helpUrl).toBe('https://oa.example.com/');
    }
    if (!viaPlan['rows']?.ok) {
      expect(viaPlan['rows'].error.code).toBe('auth');
      expect(viaPlan['rows'].error.helpUrl).toBe('https://oa.example.com/');
    }
  });

  it('★ 响应超限：两条读路径都归 parse，不是一边 browser 一边 parse', async () => {
    const viaRecipe = await recipeReader({ ok: false, code: 'too-large', message: '响应超过 4 字节' }).request(RECIPE);
    const viaPlan = await planReader('too-large').plan(PLAN);

    expect(viaRecipe.ok).toBe(false);
    expect(viaPlan['rows']?.ok).toBe(false);
    if (!viaRecipe.ok) expect(viaRecipe.error.code).toBe('parse');
    if (!viaPlan['rows']?.ok) expect(viaPlan['rows'].error.code).toBe('parse');
  });

  it('★ 引用取不到：两条读路径都归 parse', async () => {
    const viaRecipe = await recipeReader({ ok: false, code: 'ref-missing', message: '引用取不到：a.nope' }).request(RECIPE);
    const viaPlan = await planReader('ref-missing').plan(PLAN);

    expect(viaRecipe.ok).toBe(false);
    expect(viaPlan['rows']?.ok).toBe(false);
    if (!viaRecipe.ok) expect(viaRecipe.error.code).toBe('parse');
    if (!viaPlan['rows']?.ok) expect(viaPlan['rows'].error.code).toBe('parse');
  });

  it('★ 计划专有的校验码仍归 invalid-request，不被归一冲掉', async () => {
    for (const code of ['too-many-steps', 'too-many-iterations', 'repeat-invalid']) {
      const out = await planReader(code).plan(PLAN);
      expect(out['rows']?.ok).toBe(false);
      if (!out['rows']?.ok) expect(out['rows'].error.code).toBe('invalid-request');
    }
  });

  it('★ 同一个码换大小写或连字符写法，归类不变（模块内只有一套归一化）', async () => {
    for (const code of ['TOO-MANY-STEPS', 'too_many_steps', 'Too-Many-Steps']) {
      const out = await planReader(code).plan(PLAN);
      if (!out['rows']?.ok) expect(out['rows'].error.code).toBe('invalid-request');
    }
    for (const code of ['TOO-LARGE', 'too_large']) {
      const out = await planReader(code).plan(PLAN);
      if (!out['rows']?.ok) expect(out['rows'].error.code).toBe('parse');
    }
  });

  it('★ requestMany 也走同一份归类：每条各自归 auth，不是一边 auth 一边 browser', async () => {
    const page = {
      ok: true,
      results: {
        a: { ok: false, code: 'auth-failed', message: '缺凭据' },
        b: { ok: false, code: 'too-large', message: '超限' },
      },
    };
    const out = await recipeReader(page).requestMany(RECIPE, { a: {}, b: {} });

    expect(out['a']?.ok).toBe(false);
    expect(out['b']?.ok).toBe(false);
    if (!out['a']?.ok) expect(out['a'].error.code).toBe('auth');
    if (!out['b']?.ok) expect(out['b'].error.code).toBe('parse');
  });
});