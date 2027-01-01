import { problemSentenceOf, schemaProblemsOf } from '../schema/json-schema.js';

export function schemaProblem(value: unknown, schema: unknown, at: string): string | null {
  const problem = schemaProblemsOf(value, schema, { path: at, undefinedIsMissing: true })[0];
  return problem === undefined ? null : problemSentenceOf(problem);
}
