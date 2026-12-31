import { describe, expect, it } from 'vitest';
import {
  FLOW_PREDICATE_KINDS,
  FLOW_REF_ROOTS,
  FLOW_VALUE_KINDS,
  checkFlowPredicate,
  checkFlowValue,
  evalPredicate,
  flowPredicateKindOf,
  flowValueKindOf,
  readRef,
  resolveValue,
} from '../flow-expr.js';
import type { FlowScope } from '../types.js';

const scope: FlowScope = {
  in: { a: [10, 20] },
  item: { name: 'x' },
  value: 3,
  steps: { s1: { out: { ok: true } } },
};

describe('flow-expr 语法表', () => {
  it('取值、谓词、引用起头的语法各只有一份表', () => {
    expect(FLOW_VALUE_KINDS).toEqual(['$lit', '$default', '$ref']);
    expect(FLOW_PREDICATE_KINDS).toEqual(['$eq', '$in', '$exists', '$and', '$not']);
    expect(FLOW_REF_ROOTS).toEqual(['in', 'steps', 'item', 'value']);
    expect(flowValueKindOf({ $lit: 1 })).toBe('$lit');
    expect(flowPredicateKindOf({ $gt: 1 } as never)).toBeUndefined();
  });

  it('引用路径的解析与求值读同一份语法', () => {
    expect(readRef('in.a.1', scope)).toBe(20);
    expect(readRef('steps.s1.out.ok', scope)).toBe(true);
    expect(readRef('item.name', scope)).toBe('x');
    expect(readRef('value', scope)).toBe(3);
    expect(readRef('missing.x', scope)).toBeUndefined();
    expect(resolveValue({ $ref: 'in.a.0' }, scope)).toBe(10);
    expect(resolveValue({ $default: [{ $ref: 'in.a.9' }, { $lit: 'fallback' }] }, scope)).toBe('fallback');
  });

  it('未知谓词校验报问题、求值不成立', () => {
    const problems: string[] = [];
    const add = (path: string, problem: string) => problems.push(`${path}:${problem}`);
    checkFlowPredicate({ $or: [] } as never, 'when', { seen: new Set(['s1']), item: false, value: false }, add);
    expect(problems).toEqual(['when:不是合法的谓词']);
    expect(evalPredicate({ $or: [] } as never, scope)).toBe(false);
  });

  it('五种子句照旧求值', () => {
    expect(evalPredicate({ $eq: [{ $ref: 'value' }, { $lit: 3 }] }, scope)).toBe(true);
    expect(evalPredicate({ $in: [{ $ref: 'value' }, [1, 3]] }, scope)).toBe(true);
    expect(evalPredicate({ $exists: { $ref: 'item.name' } }, scope)).toBe(true);
    expect(evalPredicate({ $and: [{ $exists: { $ref: 'value' } }, { $not: { $exists: { $ref: 'item.nope' } } }] }, scope)).toBe(true);
  });

  it('引用校验的起头约束仍逐字保留', () => {
    const problems: string[] = [];
    const add = (path: string, problem: string) => problems.push(`${path}:${problem}`);
    const context = { seen: new Set(['s1']), item: false, value: false };
    checkFlowValue({ $ref: 'later.x' }, 'when', context, add);
    checkFlowValue({ $ref: 'steps.other' }, 'when', context, add);
    checkFlowValue({ $ref: 'item.name' }, 'when', context, add);
    checkFlowValue({ $ref: 'value' }, 'when', context, add);
    checkFlowValue({ $ref: 'bogus.x' }, 'when', context, add);
    expect(problems).toEqual([
      'when:$ref 只能从 in / steps / item / value 起头：later.x',
      'when:$ref 引用了还没出现的步骤：other',
      'when:$ref 的 item 只在 forEach 步骤里可用',
      'when:$ref 的 value 只在 poll.until 里可用',
      'when:$ref 只能从 in / steps / item / value 起头：bogus.x',
    ]);
  });
});
