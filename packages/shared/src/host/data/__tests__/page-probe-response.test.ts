import { describe, expect, it } from 'vitest';
import {
  planResponseLiteralOf,
  responseProblemsOf,
  responseSpecLiteralOf,
  responseSpecOf,
} from '../page-probe-response.js';

function problemsOf(value: unknown, mode: 'recipe' | 'call' | 'plan-step', repeat?: unknown, whileValue?: unknown) {
  return responseProblemsOf(value, mode, repeat, whileValue);
}

describe('responseProblemsOf', () => {
  it('recipe / call 只认 json / text', () => {
    expect(problemsOf({ kind: 'text' }, 'recipe')).toEqual([]);
    expect(problemsOf({ kind: undefined }, 'call')).toEqual([]);
    expect(problemsOf({ kind: 'html' }, 'recipe').map((one) => one.problem)).toContain('response.kind 只认 json / text');
    expect(problemsOf({ kind: 'bytes' }, 'call').map((one) => one.problem)).toContain('response.kind 只认 json / text');
  });

  it('四类 kind 在三种模式下的允许矩阵', () => {
    const kinds = ['json', 'text', 'bytes', 'html'];
    const recipe = { json: [], text: [], bytes: ['response.kind 只认 json / text'], html: ['response.kind 只认 json / text'] };
    const call = { json: [], text: [], bytes: ['response.kind 只认 json / text'], html: ['response.kind 只认 json / text'] };
    const plan = { json: [], text: [], bytes: [], html: [] };
    for (const kind of kinds) {
      expect(problemsOf({ kind }, 'recipe').map((one) => one.problem)).toEqual(recipe[kind as 'json']);
      expect(problemsOf({ kind }, 'call').map((one) => one.problem)).toEqual(call[kind as 'json']);
      expect(problemsOf({ kind, selector: kind === 'html' ? 'tr' : undefined }, 'plan-step').map((one) => one.problem)).toEqual(
        plan[kind as 'json'],
      );
    }
    expect(problemsOf({ kind: undefined }, 'recipe').map((one) => one.problem)).toEqual(['response.kind 只认 json / text']);
  });

  it('plan-step 的 html：要 selector、不许 path / 显式 maxBytes、fields 非空', () => {
    const problems = problemsOf(
      { kind: 'html', path: 'rows', maxBytes: 10, fields: { title: '' } },
      'plan-step',
    ).map((one) => one.path);
    expect(problems).toEqual(
      expect.arrayContaining(['response.selector', 'response.path', 'response.maxBytes', 'response.fields.title']),
    );
  });

  it('plan-step 非 html 不许 selector / fields，未知 kind 报错', () => {
    expect(problemsOf({ kind: 'json', selector: 'tr' }, 'plan-step').map((one) => one.problem)).toContain(
      'selector / fields 只用于 html 响应',
    );
    expect(problemsOf({ kind: 'xml' }, 'plan-step').map((one) => one.problem)).toContain(
      'response.kind 只认 json / text / bytes / html',
    );
    expect(problemsOf({ kind: 'html', selector: 'tr', fields: { title: 'td' } }, 'plan-step')).toEqual([]);
  });

  it('saveAs 只用于 bytes，且与分页互斥', () => {
    expect(problemsOf({ kind: 'text', saveAs: 'attachment' }, 'plan-step').map((one) => one.problem)).toContain(
      'saveAs 只用于 bytes 响应',
    );
    expect(
      problemsOf({ kind: 'bytes', saveAs: 'attachment' }, 'plan-step', { over: '1..2' }).map((one) => one.problem),
    ).toContain('saveAs 与分页只能给一个');
    expect(problemsOf({ kind: 'bytes', saveAs: 'attachment' }, 'plan-step')).toEqual([]);
  });

  it('response 不是对象时直接报错；path / maxBytes 边界保持', () => {
    expect(problemsOf('x', 'call')).toEqual([{ path: 'response', problem: 'response 要是对象' }]);
    expect(problemsOf({ path: 'a..b', maxBytes: 0 }, 'recipe').map((one) => one.path)).toEqual(
      expect.arrayContaining(['response.path', 'response.maxBytes']),
    );
  });
});

describe('responseSpecOf 与 literal', () => {
  it('kind 归一与 maxBytes 默认值', () => {
    expect(responseSpecOf(undefined)).toEqual({ kind: 'json', path: undefined, maxBytes: 2_000_000 });
    expect(responseSpecOf({ kind: 'html', path: 'a', maxBytes: 5 })).toEqual({
      kind: 'html',
      path: 'a',
      maxBytes: 5,
    });
    expect(responseSpecOf({ kind: 'xml' }).kind).toBe('json');
  });

  it('recipe 与 plan 的 response literal 形状', () => {
    expect(responseSpecLiteralOf(responseSpecOf({ kind: 'text', path: 'a.b', maxBytes: 10 }))).toBe(
      '{ kind: "text", path: "a.b", maxBytes: 10 }',
    );
    expect(planResponseLiteralOf({ kind: 'html', selector: 'table tr', fields: { title: 'td' } })).toBe(
      '{ kind: "html", path: undefined, maxBytes: 2000000, selector: "table tr", fields: {"title":"td"} }',
    );
  });
});
