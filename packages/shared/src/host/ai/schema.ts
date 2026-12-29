import { schemaProblemsOf, type JsonSchemaProblem } from '../schema/json-schema.js';
import type { JsonSchema } from './types.js';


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
