import { text as textOf } from '../../contract/guards.js';
import type { AuthLoss } from '../../contract/readers/data.js';
import { normalizeAuthLossOf } from '../../contract/readers/auth-loss.js';

export { authLossProblemsOf } from '../../contract/readers/auth-loss.js';
export type { AuthLossProblem } from '../../contract/readers/auth-loss.js';


export interface AuthLossNotice {
  readonly message: string;
  readonly loginUrl?: string;
}

const AUTH_WORDS = /登录|登陆|超时|会话|未授权|请重新|login|log in|session|expired|unauthorized|auth/i;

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


export function authLossScriptLines(authLoss: AuthLoss | undefined): string[] {
  const normalized = authLoss === undefined ? undefined : normalizeAuthLossOf(authLoss);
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
