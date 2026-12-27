import { describe, expect, it } from 'vitest';
import type { RequestRecipe } from '../../../contract/readers/data.js';
import { recipeBodyTextOf, recipeWireOf } from '../recipe-wire.js';

const BASE: RequestRecipe = {
  origin: 'https://x.example.com',
  request: {
    method: 'POST',
    path: '/api/form',
    query: { a: '1' },
    headers: { 'x-base': 'base' },
    contentType: 'form',
    body: { title: 't', note: 'n' },
  },
};

describe('recipeWireOf：一份规范化的线上请求', () => {
  it('★ 合并 query / headers / body，form 按 URLSearchParams 编码', () => {
    const wire = recipeWireOf(BASE, { query: { b: '2' }, headers: { 'x-extra': 'e' }, body: { title: 'u', note: 'm' } });
    expect(wire.url).toBe('https://x.example.com/api/form?a=1&b=2');
    expect(wire.headers).toEqual({ 'x-base': 'base', 'x-extra': 'e' });
    expect(wire.contentType).toBe('form');
    expect(recipeBodyTextOf(wire)).toBe('title=u&note=m');
  });

  it('★ 校验先行：非法 form body 直接拒，并点名字段（不再悄悄 String 成 [object Object]）', () => {
    const bad: RequestRecipe = {
      ...BASE,
      request: { ...BASE.request, body: { title: { id: 1 } } },
    };
    expect(() => recipeWireOf(bad, {})).toThrow(/body\.title/);
  });

  it('★ 缺 origin 统一用完整那句提示', () => {
    const bare: RequestRecipe = { ...BASE, origin: undefined, site: 'x.example.com' };
    expect(() => recipeWireOf(bare, {})).toThrow('这条配方还没解析站点：缺少 origin（只写 site 的配方要先经宿主解析）');
  });

  it('★ JSON body 原样传字符串，其余走紧凑 JSON；response 取覆盖或默认值', () => {
    const json: RequestRecipe = {
      ...BASE,
      request: { method: 'POST', path: '/api/json', contentType: 'json', body: { k: 'v' } },
    };
    expect(recipeBodyTextOf(recipeWireOf(json, {}))).toBe('{"k":"v"}');
    expect(recipeBodyTextOf(recipeWireOf(json, { body: 'raw' }))).toBe('raw');
    expect(recipeWireOf(json, { response: { kind: 'text', maxBytes: 10 } }).response).toEqual({
      kind: 'text',
      path: undefined,
      maxBytes: 10,
    });
  });
});
