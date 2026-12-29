import { pathSegmentsProblem, text } from '../guards.js';
import type { AuthLoss } from './data.js';

export interface AuthLossProblem {
  readonly path: string;
  readonly problem: string;
}

const AUTH_LOSS_KEYS = ['path', 'equals', 'in', 'messagePath'];

export function primitiveValueOf(value: unknown): boolean {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

export function authLossProblemsOf(at: string, value: unknown): readonly AuthLossProblem[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return [{ path: at, problem: `${at} 要是对象` }];
  }
  const record = value as Readonly<Record<string, unknown>>;
  const problems: AuthLossProblem[] = [];
  const unknown = Object.keys(record).filter((key) => !AUTH_LOSS_KEYS.includes(key));
  if (unknown.length > 0) {
    problems.push({ path: at, problem: `${at} 里有不认的键 ${unknown.map((key) => JSON.stringify(key)).join(' / ')}` });
  }
  if (text(record['path']) === '') problems.push({ path: `${at}.path`, problem: `${at}.path 不能为空` });
  const pathProblem = pathSegmentsProblem(record['path'], `${at}.path`);
  if (pathProblem !== undefined) problems.push({ path: `${at}.path`, problem: pathProblem });
  const hasEquals = record['equals'] !== undefined;
  if (hasEquals && !primitiveValueOf(record['equals'])) {
    problems.push({
      path: `${at}.equals`,
      problem: `${at}.equals 只支持字符串 / 数字 / 布尔 / null`,
    });
  }
  if (record['in'] !== undefined && !Array.isArray(record['in'])) {
    problems.push({ path: `${at}.in`, problem: `${at}.in 要是数组` });
  }
  if (Array.isArray(record['in']) && record['in'].some((one) => !primitiveValueOf(one))) {
    problems.push({
      path: `${at}.in`,
      problem: `${at}.in 的元素只支持字符串 / 数字 / 布尔 / null`,
    });
  }
  const hasIn = Array.isArray(record['in']) && record['in'].length > 0;
  if (!hasEquals && !hasIn) problems.push({ path: at, problem: `${at} 的 equals 或 in 至少给一个` });
  if (hasEquals && hasIn) problems.push({ path: at, problem: `${at} 的 equals 与 in 只给一个` });
  if (record['messagePath'] !== undefined && text(record['messagePath']) === '') {
    problems.push({ path: `${at}.messagePath`, problem: `${at}.messagePath 不能为空` });
  }
  const messageProblem = pathSegmentsProblem(record['messagePath'], `${at}.messagePath`);
  if (messageProblem !== undefined) problems.push({ path: `${at}.messagePath`, problem: messageProblem });
  return problems;
}

export function normalizeAuthLossOf(authLoss: AuthLoss): AuthLoss {
  return {
    path: authLoss.path.trim(),
    ...(authLoss.equals === undefined ? {} : { equals: authLoss.equals }),
    ...(authLoss.in === undefined || !Array.isArray(authLoss.in) ? {} : { in: [...authLoss.in] }),
    ...(authLoss.messagePath === undefined ? {} : { messagePath: authLoss.messagePath.trim() }),
  };
}
