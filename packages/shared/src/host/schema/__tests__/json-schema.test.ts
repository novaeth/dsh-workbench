import { describe, expect, it } from 'vitest';
import { problemPathOf, problemSentenceOf, schemaProblemsOf } from '../json-schema.js';

describe('JSON Schema 子集规则', () => {
  it('七种类型各自判定，integer 只收整数', () => {
    expect(schemaProblemsOf({}, { type: 'object' })).toEqual([]);
    expect(schemaProblemsOf([], { type: 'array' })).toEqual([]);
    expect(schemaProblemsOf('x', { type: 'string' })).toEqual([]);
    expect(schemaProblemsOf(1.5, { type: 'number' })).toEqual([]);
    expect(schemaProblemsOf(2, { type: 'integer' })).toEqual([]);
    expect(schemaProblemsOf(true, { type: 'boolean' })).toEqual([]);
    expect(schemaProblemsOf(null, { type: 'null' })).toEqual([]);
    expect(schemaProblemsOf(2.5, { type: 'integer' })).toEqual([
      { kind: 'type', path: '$', types: ['integer'] },
    ]);
    expect(schemaProblemsOf([], { type: 'object' })).toEqual([{ kind: 'type', path: '$', types: ['object'] }]);
    expect(schemaProblemsOf(null, { type: 'object' })).toEqual([{ kind: 'type', path: '$', types: ['object'] }]);
  });

  it('type 数组任一满足即可，失败时带回整组类型', () => {
    expect(schemaProblemsOf('3', { type: ['string', 'number'] })).toEqual([]);
    expect(schemaProblemsOf(true, { type: ['string', 'number'] })).toEqual([
      { kind: 'type', path: '$', types: ['string', 'number'] },
    ]);
  });

  it('enum 只接受列出的值', () => {
    expect(schemaProblemsOf('board', { enum: ['board', 'once'] })).toEqual([]);
    expect(schemaProblemsOf('看板', { enum: ['board', 'once'] })).toEqual([
      { kind: 'enum', path: '$', allowed: ['board', 'once'] },
    ]);
  });

  it('required 报对象路径与缺的键', () => {
    expect(schemaProblemsOf({}, { required: ['a', 'b'] })).toEqual([
      { kind: 'required', path: '$', key: 'a' },
      { kind: 'required', path: '$', key: 'b' },
    ]);
    expect(schemaProblemsOf({ a: 1, b: 2 }, { required: ['a', 'b'] })).toEqual([]);
  });

  it('requiredUnderProperties 只按 properties 查必填（AI 既有语义）', () => {
    const options = { requiredUnderProperties: true };
    expect(schemaProblemsOf({}, { required: ['a'] }, options)).toEqual([]);
    expect(schemaProblemsOf({}, { required: ['a'], properties: {} }, options)).toEqual([
      { kind: 'required', path: '$', key: 'a' },
    ]);
    expect(schemaProblemsOf(true, { required: ['a'], properties: {} }, options)).toEqual([
      { kind: 'required', path: '$', key: 'a' },
    ]);
  });

  it('undefinedIsMissing 把显式 undefined 当缺字段（流程既有语义）', () => {
    const options = { undefinedIsMissing: true };
    expect(schemaProblemsOf({ a: undefined }, { required: ['a'] }, options)).toEqual([
      { kind: 'required', path: '$', key: 'a' },
    ]);
    expect(
      schemaProblemsOf({ a: undefined }, { properties: { a: { type: 'string' } } }, options),
    ).toEqual([]);
    expect(schemaProblemsOf({ a: undefined }, { required: ['a'] })).toEqual([]);
  });

  it('properties 与 items 递归并拼路径', () => {
    const schema = {
      type: 'object',
      properties: {
        list: { type: 'array', items: { type: 'integer' } },
        box: { type: 'object', properties: { name: { type: 'string' } } },
      },
    };
    expect(schemaProblemsOf({ list: [1, 2.5], box: { name: 1 } }, schema)).toEqual([
      { kind: 'type', path: '$.list[1]', types: ['integer'] },
      { kind: 'type', path: '$.box.name', types: ['string'] },
    ]);
    expect(schemaProblemsOf({}, schema, { path: '值' })).toEqual([]);
    expect(schemaProblemsOf({ list: [true] }, schema, { path: '值' })).toEqual([
      { kind: 'type', path: '值.list[0]', types: ['integer'] },
    ]);
  });

  it('strict 只按 flag 检查未知关键字', () => {
    const schema = { type: 'object', 'x-unknown': true, another: 1 };
    expect(schemaProblemsOf({}, schema)).toEqual([]);
    expect(schemaProblemsOf({}, schema, { strict: true })).toEqual([
      { kind: 'unknown-key', path: '$', key: 'x-unknown' },
      { kind: 'unknown-key', path: '$', key: 'another' },
    ]);
  });

  it('问题顺序：未知关键字 → 类型（失败即返回）→ 枚举 → 必填 → 子项 → items', () => {
    const schema = {
      type: 'object',
      enum: [{ a: 1 }],
      required: ['a'],
      properties: { a: { type: 'string' } },
      'x-unknown': true,
    };
    expect(schemaProblemsOf({ a: 1 }, schema, { strict: true })).toEqual([
      { kind: 'unknown-key', path: '$', key: 'x-unknown' },
      { kind: 'enum', path: '$', allowed: [{ a: 1 }] },
      { kind: 'type', path: '$.a', types: ['string'] },
    ]);
    expect(schemaProblemsOf('x', schema, { strict: true })[1]).toEqual({
      kind: 'type',
      path: '$',
      types: ['object'],
    });
    expect(schemaProblemsOf({}, { type: 'array', items: { type: 'string' } }, { path: '值' })).toEqual([
      { kind: 'type', path: '值', types: ['array'] },
    ]);
    expect(schemaProblemsOf([1], { type: 'array', items: { type: 'string' } }, { path: '值' })).toEqual([
      { kind: 'type', path: '值[0]', types: ['string'] },
    ]);
  });


  it('problemSentenceOf 全量覆盖四类问题，按展示面显式分叉', () => {
    const problems = [
      { kind: 'unknown-key', path: '$', key: 'x-unknown' },
      { kind: 'type', path: '值.a', types: ['string', 'number'] },
      { kind: 'enum', path: '值', allowed: ['board', 'once'] },
      { kind: 'required', path: '值', key: 'summary' },
    ] as const;
    expect(problems.map((problem) => problemSentenceOf(problem))).toEqual([
      '不认识的 schema 关键字：x-unknown',
      '值.a 要是 string | number',
      '值 只能是 board / once',
      '值.summary 要给',
    ]);
    expect(problems.map((problem) => problemSentenceOf(problem, { style: 'field' }))).toEqual([
      '不认识的 schema 关键字：x-unknown',
      '类型应为 string | number',
      '取值不在枚举里',
      '缺必填字段',
    ]);
    expect(problems.map(problemPathOf)).toEqual(['$', '值.a', '值', '值.summary']);
  });

  it('非对象 schema 不报问题', () => {
    expect(schemaProblemsOf(1, undefined)).toEqual([]);
    expect(schemaProblemsOf(1, null)).toEqual([]);
    expect(schemaProblemsOf(1, 'x')).toEqual([]);
  });
});
