import { pathSegmentsProblem, text as textOf } from '../../contract/guards.js';
import type { AuthLoss } from '../../contract/readers/data.js';


export interface AuthLossNotice {
  readonly message: string;
  readonly loginUrl?: string;
}

export interface AuthLossProblem {
  readonly path: string;
  readonly problem: string;
}

const AUTH_WORDS = /登录|登陆|超时|会话|未授权|请重新|login|log in|session|expired|unauthorized|auth/i;

function primitiveValue(value: unknown): boolean {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}


export function authLossOf(value: unknown): AuthLossNotice | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Readonly<Record<string, unknown>>;
  const status = record['status'] ?? record['statusCode'];
  const numeric = typeof status === 'string' && status.trim() !== '' ? Number(status) : status;
  const message = textOf(
    record['message'] ?? record['msg'] ?? record['error'] ?? record['errorMessage'] ?? record['detail'],
  );
  const url = textOf(record['loginUrl'] ?? record['loginURL'] ?? record['url'] ?? record['redirect']);
  const loginUrl = /\/login(?:[?#]|$)/i.test(url) ? url : undefined;
  const needsLogin =
    record['status'] === false ||
    record['success'] === false ||
    record['loggedIn'] === false ||
    record['authenticated'] === false;
  if (numeric === 401) {
    return {
      message: message === '' ? `HTTP ${String(numeric)}` : message,
      ...(loginUrl === undefined ? {} : { loginUrl }),
    };
  }
  if (!needsLogin || !AUTH_WORDS.test(message)) return undefined;
  return { message, ...(loginUrl === undefined ? {} : { loginUrl }) };
}


export function authLossProblemsOf(at: string, value: unknown): readonly AuthLossProblem[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return [{ path: at, problem: `${at} 要是对象` }];
  }
  const record = value as Readonly<Record<string, unknown>>;
  const problems: AuthLossProblem[] = [];
  const unknown = Object.keys(record).filter((key) => !['path', 'equals', 'in', 'messagePath'].includes(key));
  if (unknown.length > 0) {
    problems.push({ path: at, problem: `${at} 里有不认的键 ${unknown.map((key) => JSON.stringify(key)).join(' / ')}` });
  }
  if (textOf(record['path']) === '') problems.push({ path: `${at}.path`, problem: 'authLoss.path 不能为空' });
  const pathProblem = pathSegmentsProblem(record['path'], `${at}.path`);
  if (pathProblem !== undefined) problems.push({ path: `${at}.path`, problem: pathProblem });
  const hasEquals = record['equals'] !== undefined;
  if (hasEquals && !primitiveValue(record['equals'])) {
    problems.push({ path: `${at}.equals`, problem: 'authLoss.equals 只支持字符串 / 数字 / 布尔 / null' });
  }
  if (record['in'] !== undefined && !Array.isArray(record['in'])) {
    problems.push({ path: `${at}.in`, problem: 'authLoss.in 要是数组' });
  }
  if (Array.isArray(record['in']) && record['in'].some((one) => !primitiveValue(one))) {
    problems.push({ path: `${at}.in`, problem: 'authLoss.in 的元素只支持字符串 / 数字 / 布尔 / null' });
  }
  const hasIn = Array.isArray(record['in']) && record['in'].length > 0;
  if (!hasEquals && !hasIn) problems.push({ path: at, problem: 'equals 或 in 至少给一个' });
  if (hasEquals && hasIn) problems.push({ path: at, problem: 'equals 与 in 只给一个' });
  if (record['messagePath'] !== undefined && textOf(record['messagePath']) === '') {
    problems.push({ path: `${at}.messagePath`, problem: 'authLoss.messagePath 不能为空' });
  }
  const messageProblem = pathSegmentsProblem(record['messagePath'], `${at}.messagePath`);
  if (messageProblem !== undefined) problems.push({ path: `${at}.messagePath`, problem: messageProblem });
  return problems;
}


export function authLossScriptLines(authLoss: AuthLoss | undefined): string[] {
  const normalized =
    authLoss === undefined
      ? undefined
      : {
          ...authLoss,
          path: authLoss.path.trim(),
          ...(authLoss.messagePath === undefined ? {} : { messagePath: authLoss.messagePath.trim() }),
        };
  return [
    `  const authLoss = ${normalized === undefined ? 'null' : JSON.stringify(normalized)};`,
    '  const authLostOf = (value) => {',
    '    if (authLoss === null) return null;',
    '    const got = pick(value, authLoss.path);',
    '    const hit = Array.isArray(authLoss.in) && authLoss.in.length > 0 ? authLoss.in.indexOf(got) >= 0 : got === authLoss.equals;',
    '    if (!hit) return null;',
    '    const message = authLoss.messagePath === undefined ? null : pick(value, authLoss.messagePath);',
    '    return typeof message === "string" && message !== "" ? message : "需要登录";',
    '  };',
  ];
}
