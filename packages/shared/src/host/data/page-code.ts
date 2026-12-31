import type { DataError, DataErrorCode } from '../../contract/readers/data.js';
import { PAGE_CODE_RULES, pageCodeRuleOf } from './page-probe-protocol.js';

const AUTH_SUFFIXES: readonly string[] = [
  'NOT_LOGGED_IN',
  'NOT_LOGIN',
  'AUTH_FAILED',
  'AUTH_REQUIRED',
  'UNAUTHENTICATED',
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
];

const PERMISSION_SUFFIXES: readonly string[] = ['FORBIDDEN', 'PERMISSION_DENIED', 'NO_PERMISSION', 'EACCES'];

const INVALID_REQUEST_CODES: readonly string[] = PAGE_CODE_RULES.filter((rule) => rule.dataCode === 'invalid-request').map(
  (rule) => rule.code.toUpperCase().replace(/-/g, '_'),
);

const PARSE_CODES: readonly string[] = PAGE_CODE_RULES.filter((rule) => rule.dataCode === 'parse').map((rule) =>
  rule.code.toUpperCase().replace(/-/g, '_'),
);

function normalizedOf(pageCode: string): string {
  return pageCode.trim().toUpperCase().replace(/-/g, '_');
}

function matches(codes: readonly string[], normalized: string): boolean {
  return codes.some((one) => normalized === one || normalized.endsWith(`_${one}`));
}


export function pageBlockerOf(pageCode: string): 'auth-required' | 'permission-denied' | undefined {
  const rule = pageCodeRuleOf(pageCode);
  if (rule !== undefined) return rule.blocker;
  const normalized = normalizedOf(pageCode);
  if (normalized === '') return undefined;
  if (matches(PERMISSION_SUFFIXES, normalized)) return 'permission-denied';
  if (matches(AUTH_SUFFIXES, normalized) || normalized.includes('UNAUTH')) return 'auth-required';
  return undefined;
}


export function isPermissionPageCode(pageCode: string): boolean {
  const rule = pageCodeRuleOf(pageCode);
  if (rule !== undefined) return rule.blocker === 'permission-denied';
  const normalized = normalizedOf(pageCode);
  return PERMISSION_SUFFIXES.some((one) => normalized.includes(one));
}

function statusOf(pageCode: string): number | undefined {
  const match = /^HTTP_(\d{3})$/.exec(normalizedOf(pageCode));
  return match === null ? undefined : Number(match[1]);
}


export function dataCodeOfPage(pageCode: string): DataErrorCode {
  const rule = pageCodeRuleOf(pageCode);
  if (rule !== undefined) return rule.dataCode;
  const normalized = normalizedOf(pageCode);
  const blocker = pageBlockerOf(pageCode);
  if (blocker === 'auth-required') return 'auth';
  if (blocker === 'permission-denied') return 'permission-denied';
  if (normalized === 'TIMEOUT' || normalized === 'CLI_TIMEOUT') return 'timeout';
  if (normalized === 'ABORTED' || normalized === 'CANCELLED') return 'aborted';
  const status = statusOf(pageCode);
  if (status === 403) return 'permission-denied';
  if (status !== undefined) return 'http';
  if (PARSE_CODES.includes(normalized)) return 'parse';
  if (INVALID_REQUEST_CODES.includes(normalized)) return 'invalid-request';
  if (normalized === 'AUTH' || normalized === 'HTTP') {
    return normalized.toLowerCase() as DataErrorCode;
  }
  return 'browser';
}


export function pageFailureOf(
  pageCode: string,
  loginUrl?: string | undefined,
): Pick<DataError, 'code'> & Partial<Pick<DataError, 'status' | 'pageCode' | 'helpUrl'>> {
  const code = dataCodeOfPage(pageCode);
  const status = statusOf(pageCode);
  return {
    code,
    ...(status === undefined ? {} : { status }),
    ...(pageCode === '' ? {} : { pageCode }),
    ...(code === 'auth' && loginUrl !== undefined ? { helpUrl: loginUrl } : {}),
  };
}


export function pageStatusOf(pageCode: string): number | undefined {
  return statusOf(pageCode);
}
