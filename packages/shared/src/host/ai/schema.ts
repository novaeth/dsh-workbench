import { problemPathOf, problemSentenceOf, schemaProblemsOf, type JsonSchemaProblem } from '../schema/json-schema.js';
import type { JsonSchema } from './types.js';


export interface SchemaProblem {
  readonly path: string;
  readonly problem: string;
}

function schemaProblemOf(problem: JsonSchemaProblem): SchemaProblem {
  return { path: problemPathOf(problem), problem: problemSentenceOf(problem, { style: 'field' }) };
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
