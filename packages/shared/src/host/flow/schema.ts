import { schemaProblemsOf, type JsonSchemaProblem } from '../schema/json-schema.js';

function problemTextOf(problem: JsonSchemaProblem): string | null {
  if (problem.kind === 'type') return `${problem.path} 要是 ${problem.types.join(' | ')}`;
  if (problem.kind === 'enum') {
    return `${problem.path} 只能是 ${problem.allowed.map((one) => String(one)).join(' / ')}`;
  }
  if (problem.kind === 'required') return `${problem.path}.${problem.key} 要给`;
  return `不认识的 schema 关键字：${problem.key}`;
}

export function schemaProblem(value: unknown, schema: unknown, at: string): string | null {
  const problem = schemaProblemsOf(value, schema, { path: at, undefinedIsMissing: true })[0];
  return problem === undefined ? null : problemTextOf(problem);
}
