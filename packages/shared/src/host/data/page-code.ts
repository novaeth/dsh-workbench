import type { DataError, DataErrorCode } from '../../contract/readers/data.js';

const AUTH_CODES: readonly string[] = [
  'NOT_LOGGED_IN',
  'NOT_LOGIN',
  'AUTH_FAILED',
  'AUTH_REQUIRED',
  'UNAUTHENTICATED',
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
];

const PERMISSION_CODES: readonly string[] = ['FORBIDDEN', 'PERMISSION_DENIED', 'NO_PERMISSION', 'EACCES'];

const PLAN_ONLY_CODES: Readonly<Record<string, DataErrorCode>> = {
  'too-many-steps': 'invalid-request',
  'too-many-iterations': 'invalid-request',
  'repeat-invalid': 'invalid-request',
};

const PARSE_CODES: readonly string[] = ['PARSE', 'SHAPE', 'PATH_MISSING', 'TOO_LARGE', 'REF_MISSING'];

function normalizedOf(pageCode: string): string {
  return pageCode.trim().toUpperCase().replace(/-/g, '_');
}

function matches(codes: readonly string[], normalized: string): boolean {
  return codes.some((one) => normalized === one || normalized.endsWith(`_${one}`));
}

/**
 * 页面码归成的阻断类别，浏览器读与数据读共用这一份判据。
 * @param pageCode 页面脚本或通道回的原始码。
 * @returns 认证类为 `auth-required`，权限类为 `permission-denied`，其余为 undefined。
 */
export function pageBlockerOf(pageCode: string): 'auth-required' | 'permission-denied' | undefined {
  const normalized = normalizedOf(pageCode);
  if (normalized === '') return undefined;
  if (matches(PERMISSION_CODES, normalized)) return 'permission-denied';
  if (matches(AUTH_CODES, normalized) || normalized.includes('UNAUTH')) return 'auth-required';
  return undefined;
}

/**
 * 判一个页面码是不是权限类，命令面与浏览器读共用。
 * @param pageCode 页面或命令回的原始码。
 * @returns 命中权限码表时为 true。
 */
export function isPermissionPageCode(pageCode: string): boolean {
  const normalized = normalizedOf(pageCode);
  return PERMISSION_CODES.some((one) => normalized.includes(one));
}

function statusOf(pageCode: string): number | undefined {
  const match = /^HTTP_(\d{3})$/.exec(normalizedOf(pageCode));
  return match === null ? undefined : Number(match[1]);
}

/**
 * 把一个页内码归成工作台错误码：三条读路径（配方 / 多条 / 读取计划）共用这一份归类。
 * @param pageCode 页面脚本或通道回的原始码。
 * @returns 工作台错误码；不认识的码归 `browser`。
 */
export function dataCodeOfPage(pageCode: string): DataErrorCode {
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
  const planOnly = PLAN_ONLY_CODES[pageCode.trim()];
  if (planOnly !== undefined) return planOnly;
  if (normalized === 'AUTH' || normalized === 'HTTP') {
    return normalized.toLowerCase() as DataErrorCode;
  }
  if (normalized === 'NOT_ON_SITE' || normalized === 'FETCH_FAILED') return 'browser';
  return 'browser';
}

/**
 * 一份页内失败的完整解释：码、HTTP 状态与登录地址都在这一次归类里给出。
 * @param pageCode 页面脚本或通道回的原始码。
 * @param loginUrl 站点的登录地址，只在归成 auth 时带上。
 * @returns 错误码与可选的 status / pageCode / helpUrl。
 */
export function pageFailureFactsOf(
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