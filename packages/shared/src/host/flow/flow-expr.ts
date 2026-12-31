import { isDeepStrictEqual } from 'node:util';
import type { FlowPredicate, FlowScope, FlowValue } from './types.js';

export const FLOW_VALUE_KINDS = ['$lit', '$default', '$ref'] as const;

export type FlowValueKind = (typeof FLOW_VALUE_KINDS)[number];

export const FLOW_PREDICATE_KINDS = ['$eq', '$in', '$exists', '$and', '$not'] as const;

export type FlowPredicateKind = (typeof FLOW_PREDICATE_KINDS)[number];

export const FLOW_REF_ROOTS = ['in', 'steps', 'item', 'value'] as const;

export type FlowRefRoot = (typeof FLOW_REF_ROOTS)[number];

export type FlowProblemSink = (path: string, problem: string) => void;

export interface FlowExprCheckContext {
  readonly seen: ReadonlySet<string>;
  readonly item: boolean;
  readonly value: boolean;
}

interface FlowValueRule {
  readonly check: (
    value: FlowValue,
    path: string,
    context: FlowExprCheckContext,
    add: FlowProblemSink,
  ) => void;
  readonly resolve: (value: FlowValue, scope: FlowScope) => unknown;
}

interface FlowPredicateRule {
  readonly check: (
    predicate: FlowPredicate,
    path: string,
    context: FlowExprCheckContext,
    add: FlowProblemSink,
  ) => void;
  readonly resolve: (predicate: FlowPredicate, scope: FlowScope) => boolean;
}

function fieldOf(value: unknown, key: string): unknown {
  if (Array.isArray(value)) {
    const index = Number.parseInt(key, 10);
    return Number.isInteger(index) && index >= 0 ? value[index] : undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  return (value as Readonly<Record<string, unknown>>)[key];
}

export function flowRefPartsOf(ref: string): readonly string[] {
  return ref.trim().split('.').filter((part) => part !== '');
}

function flowRefRootOf(parts: readonly string[]): FlowRefRoot | undefined {
  return FLOW_REF_ROOTS.find((root) => root === parts[0]);
}

function flowRefTailOf(root: FlowRefRoot, parts: readonly string[]): readonly string[] {
  return root === 'steps' ? parts.slice(2) : parts.slice(1);
}

export function flowValueKindOf(value: FlowValue): FlowValueKind | undefined {
  return FLOW_VALUE_KINDS.find((kind) => kind in value);
}

export function flowPredicateKindOf(predicate: FlowPredicate): FlowPredicateKind | undefined {
  return FLOW_PREDICATE_KINDS.find((kind) => kind in predicate);
}

export function readRef(path: string, scope: FlowScope): unknown {
  const parts = flowRefPartsOf(path);
  const root = flowRefRootOf(parts);
  if (root === undefined) return undefined;
  let current: unknown;
  if (root === 'in') current = scope.in;
  else if (root === 'item') current = scope.item;
  else if (root === 'value') current = scope.value;
  else {
    const id = parts[1];
    if (id === undefined) return undefined;
    current = scope.steps[id];
  }
  for (const part of flowRefTailOf(root, parts)) current = fieldOf(current, part);
  return current;
}

function sameValue(left: unknown, right: unknown): boolean {
  return isDeepStrictEqual(left, right);
}

interface CheckableRule<T> {
  readonly check: (value: T, path: string, context: FlowExprCheckContext, add: FlowProblemSink) => void;
}

function checkExpression<T, K extends string>(
  value: T,
  kind: K | undefined,
  rules: Readonly<Record<K, CheckableRule<T>>>,
  missing: string,
  path: string,
  context: FlowExprCheckContext,
  add: FlowProblemSink,
): void {
  if (kind === undefined) {
    add(path, missing);
    return;
  }
  rules[kind].check(value, path, context, add);
}

function checkFlowRef(
  raw: string,
  path: string,
  context: FlowExprCheckContext,
  add: FlowProblemSink,
): void {
  const ref = raw.trim();
  if (ref === '') {
    add(path, '$ref 不能为空');
    return;
  }
  const parts = flowRefPartsOf(ref);
  const root = flowRefRootOf(parts);
  if (root === undefined) {
    add(path, parts.length === 0 ? '$ref 不能为空' : `$ref 只能从 ${FLOW_REF_ROOTS.join(' / ')} 起头：${ref}`);
    return;
  }
  if (root === 'in') return;
  if (root === 'steps') {
    const id = parts[1];
    if (id === undefined) {
      add(path, '$ref 指向 steps 时要写到步骤 id');
      return;
    }
    if (!context.seen.has(id)) add(path, `$ref 引用了还没出现的步骤：${id}`);
    return;
  }
  if (root === 'item') {
    if (!context.item) add(path, '$ref 的 item 只在 forEach 步骤里可用');
    return;
  }
  if (!context.value) add(path, '$ref 的 value 只在 poll.until 里可用');
}

const FLOW_VALUE_RULES: Readonly<Record<FlowValueKind, FlowValueRule>> = {
  $lit: {
    check: () => {},
    resolve: (value) => ('$lit' in value ? value.$lit : undefined),
  },
  $default: {
    check: (value, path, context, add) => {
      if (!('$default' in value)) return;
      checkFlowValue(value.$default[0], `${path}.$default[0]`, context, add);
      checkFlowValue(value.$default[1], `${path}.$default[1]`, context, add);
    },
    resolve: (value, scope) => {
      if (!('$default' in value)) return undefined;
      const first = resolveValue(value.$default[0], scope);
      return first === undefined ? resolveValue(value.$default[1], scope) : first;
    },
  },
  $ref: {
    check: (value, path, context, add) => {
      if (!('$ref' in value)) return;
      checkFlowRef(value.$ref, path, context, add);
    },
    resolve: (value, scope) => ('$ref' in value ? readRef(value.$ref, scope) : undefined),
  },
};

const FLOW_PREDICATE_RULES: Readonly<Record<FlowPredicateKind, FlowPredicateRule>> = {
  $eq: {
    check: (predicate, path, context, add) => {
      if (!('$eq' in predicate)) return;
      checkFlowValue(predicate.$eq[0], `${path}.$eq[0]`, context, add);
      checkFlowValue(predicate.$eq[1], `${path}.$eq[1]`, context, add);
    },
    resolve: (predicate, scope) => {
      if (!('$eq' in predicate)) return false;
      return sameValue(resolveValue(predicate.$eq[0], scope), resolveValue(predicate.$eq[1], scope));
    },
  },
  $in: {
    check: (predicate, path, context, add) => {
      if (!('$in' in predicate)) return;
      checkFlowValue(predicate.$in[0], `${path}.$in[0]`, context, add);
    },
    resolve: (predicate, scope) => {
      if (!('$in' in predicate)) return false;
      const needle = resolveValue(predicate.$in[0], scope);
      return predicate.$in[1].some((candidate) => sameValue(candidate, needle));
    },
  },
  $exists: {
    check: (predicate, path, context, add) => {
      if (!('$exists' in predicate)) return;
      checkFlowValue(predicate.$exists, `${path}.$exists`, context, add);
    },
    resolve: (predicate, scope) => {
      if (!('$exists' in predicate)) return false;
      const value = resolveValue(predicate.$exists, scope);
      return value !== undefined && value !== null;
    },
  },
  $and: {
    check: (predicate, path, context, add) => {
      if (!('$and' in predicate)) return;
      predicate.$and.forEach((item, index) => {
        checkFlowPredicate(item, `${path}.$and[${index}]`, context, add);
      });
    },
    resolve: (predicate, scope) =>
      '$and' in predicate ? predicate.$and.every((item) => evalPredicate(item, scope)) : false,
  },
  $not: {
    check: (predicate, path, context, add) => {
      if (!('$not' in predicate)) return;
      checkFlowPredicate(predicate.$not, `${path}.$not`, context, add);
    },
    resolve: (predicate, scope) => ('$not' in predicate ? !evalPredicate(predicate.$not, scope) : false),
  },
};

export function checkFlowValue(value: FlowValue, path: string, context: FlowExprCheckContext, add: FlowProblemSink): void {
  checkExpression(value, flowValueKindOf(value), FLOW_VALUE_RULES, '不是合法的取值表达式', path, context, add);
}

export function resolveValue(value: FlowValue, scope: FlowScope): unknown {
  const kind = flowValueKindOf(value);
  return kind === undefined ? undefined : FLOW_VALUE_RULES[kind].resolve(value, scope);
}

export function checkFlowPredicate(predicate: FlowPredicate, path: string, context: FlowExprCheckContext, add: FlowProblemSink): void {
  checkExpression(predicate, flowPredicateKindOf(predicate), FLOW_PREDICATE_RULES, '不是合法的谓词', path, context, add);
}

export function evalPredicate(predicate: FlowPredicate, scope: FlowScope): boolean {
  const kind = flowPredicateKindOf(predicate);
  return kind === undefined ? false : FLOW_PREDICATE_RULES[kind].resolve(predicate, scope);
}

export function resolveInput(
  values: Readonly<Record<string, FlowValue>> | undefined,
  scope: FlowScope,
): Readonly<Record<string, unknown>> {
  if (values === undefined) return {};
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) input[key] = resolveValue(value, scope);
  return input;
}
