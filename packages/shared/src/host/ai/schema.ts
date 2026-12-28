import { schemaProblemsOf, type JsonSchemaProblem } from '../schema/json-schema.js';
import type { JsonSchema } from './types.js';

/** 一处不合 schema 的地方。 */
export interface SchemaProblem {
  readonly path: string;
  readonly problem: string;
}

function schemaProblemOf(problem: JsonSchemaProblem): SchemaProblem {
  if (problem.kind === 'unknown-key') {
    return { path: problem.path, problem: `不认识的 schema 关键字：${problem.key}` };
  }
  if (problem.kind === 'type') {
    return { path: problem.path, problem: `类型应为 ${problem.types.join(' | ')}` };
  }
  if (problem.kind === 'enum') return { path: problem.path, problem: '取值不在枚举里' };
  return { path: `${problem.path}.${problem.key}`, problem: '缺必填字段' };
}

/**
 * 校验一个值是否合 schema。
 * @param value 模型给出来的值。
 * @param schema 模块给的形状。
 * @param strict 为真时不认识的关键字也算问题。
 * @param path 起点路径，递归时用。
 * @returns 问题清单；空表示通过。
 */
export function problemsOf(
  value: unknown,
  schema: JsonSchema,
  strict = false,
  path = '$',
): SchemaProblem[] {
  return schemaProblemsOf(value, schema, {
    strict,
    path,
    requiredUnderProperties: true,
  }).map(schemaProblemOf);
}
