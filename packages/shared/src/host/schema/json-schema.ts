import { isRecord } from '../../contract/guards.js';

export type JsonSchemaProblem =
  | { readonly kind: 'unknown-key'; readonly path: string; readonly key: string }
  | { readonly kind: 'type'; readonly path: string; readonly types: readonly string[] }
  | { readonly kind: 'enum'; readonly path: string; readonly allowed: readonly unknown[] }
  | { readonly kind: 'required'; readonly path: string; readonly key: string };

export interface JsonSchemaOptions {
  readonly strict?: boolean;
  readonly path?: string;
  readonly requiredUnderProperties?: boolean;
  readonly undefinedIsMissing?: boolean;
}

const KNOWN_KEYS: readonly string[] = [
  'type',
  'required',
  'properties',
  'items',
  'enum',
  'description',
  'title',
  'additionalProperties',
];

function matchesType(value: unknown, type: string): boolean {
  if (type === 'object') return isRecord(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'string') return typeof value === 'string';
  if (type === 'boolean') return typeof value === 'boolean';
  if (type === 'null') return value === null;
  return true;
}

function typesOf(schema: Record<string, unknown>): readonly string[] {
  const raw = schema['type'];
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.filter((one): one is string => typeof one === 'string');
  return [];
}

function collectProblems(
  value: unknown,
  schema: unknown,
  options: JsonSchemaOptions,
  path: string,
  problems: JsonSchemaProblem[],
): void {
  if (typeof schema !== 'object' || schema === null) return;
  const rule = schema as Record<string, unknown>;
  if (options.strict === true) {
    for (const key of Object.keys(rule)) {
      if (!KNOWN_KEYS.includes(key)) problems.push({ kind: 'unknown-key', path, key });
    }
  }
  const types = typesOf(rule);
  if (types.length > 0 && !types.some((type) => matchesType(value, type))) {
    problems.push({ kind: 'type', path, types });
    return;
  }
  const allowed = rule['enum'];
  if (Array.isArray(allowed) && !allowed.some((one) => one === value)) {
    problems.push({ kind: 'enum', path, allowed });
  }
  const required = rule['required'];
  const properties = rule['properties'];
  if (options.requiredUnderProperties === true) {
    if (isRecord(properties)) {
      const body =
        typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
      if (Array.isArray(required)) {
        for (const key of required) {
          if (typeof key !== 'string') continue;
          if (!Object.hasOwn(body, key)) problems.push({ kind: 'required', path, key });
        }
      }
      if (typeof value === 'object' && value !== null) {
        for (const [key, child] of Object.entries(properties)) {
          if (typeof child !== 'object' || child === null) continue;
          if (!Object.hasOwn(value, key)) continue;
          collectProblems(
            (value as Record<string, unknown>)[key],
            child,
            options,
            `${path}.${key}`,
            problems,
          );
        }
      }
    }
  } else {
    if (Array.isArray(required) && isRecord(value)) {
      for (const key of required) {
        if (typeof key !== 'string') continue;
        const missing =
          options.undefinedIsMissing === true
            ? value[key] === undefined
            : !Object.hasOwn(value, key);
        if (missing) problems.push({ kind: 'required', path, key });
      }
    }
    if (isRecord(properties) && isRecord(value)) {
      for (const [key, child] of Object.entries(properties)) {
        if (typeof child !== 'object' || child === null) continue;
        const missing =
          options.undefinedIsMissing === true
            ? value[key] === undefined
            : !Object.hasOwn(value, key);
        if (missing) continue;
        collectProblems(value[key], child, options, `${path}.${key}`, problems);
      }
    }
  }
  const items = rule['items'];
  if (typeof items === 'object' && items !== null && Array.isArray(value)) {
    value.forEach((one, index) => {
      collectProblems(one, items, options, `${path}[${String(index)}]`, problems);
    });
  }
}

export function schemaProblemsOf(
  value: unknown,
  schema: unknown,
  options: JsonSchemaOptions = {},
): readonly JsonSchemaProblem[] {
  const problems: JsonSchemaProblem[] = [];
  collectProblems(value, schema, options, options.path ?? '$', problems);
  return problems;
}

export type ProblemSentenceStyle = 'full' | 'field';

export interface ProblemSentenceOptions {
  readonly style?: ProblemSentenceStyle;
}

export function problemSentenceOf(
  problem: JsonSchemaProblem,
  options: ProblemSentenceOptions = {},
): string {
  const style = options.style ?? 'full';
  switch (problem.kind) {
    case 'unknown-key':
      return `不认识的 schema 关键字：${problem.key}`;
    case 'type':
      return style === 'full'
        ? `${problem.path} 要是 ${problem.types.join(' | ')}`
        : `类型应为 ${problem.types.join(' | ')}`;
    case 'enum':
      return style === 'full'
        ? `${problem.path} 只能是 ${problem.allowed.map((one) => String(one)).join(' / ')}`
        : '取值不在枚举里';
    case 'required':
      return style === 'full' ? `${problem.path}.${problem.key} 要给` : '缺必填字段';
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

export function problemPathOf(problem: JsonSchemaProblem): string {
  switch (problem.kind) {
    case 'required':
      return `${problem.path}.${problem.key}`;
    case 'unknown-key':
    case 'type':
    case 'enum':
      return problem.path;
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}
