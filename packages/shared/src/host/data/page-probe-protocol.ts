import type { DataErrorCode } from '../../contract/readers/data.js';
import { DATA_DEFAULT_TIMEOUT_MS } from '../../contract/data-limits.js';

export const PAGE_CODE = {
  notOnSite: 'not-on-site',
  authFailed: 'auth-failed',
  notLoggedIn: 'not-logged-in',
  forbidden: 'forbidden',
  fetchFailed: 'fetch-failed',
  timeout: 'timeout',
  parse: 'parse',
  shape: 'shape',
  pathMissing: 'path-missing',
  tooLarge: 'too-large',
  refMissing: 'ref-missing',
  tooManySteps: 'too-many-steps',
  tooManyIterations: 'too-many-iterations',
  repeatInvalid: 'repeat-invalid',
} as const;

export type PageCode = (typeof PAGE_CODE)[keyof typeof PAGE_CODE];

export const PAGE_HTTP_CODE_PREFIX = 'http-';

export interface PageCodeRule {
  readonly code: PageCode;
  readonly dataCode: DataErrorCode;
  readonly blocker?: 'auth-required' | 'permission-denied' | undefined;
}

const BROWSER_PAGE_CODES: readonly PageCode[] = [PAGE_CODE.notOnSite, PAGE_CODE.fetchFailed];
const AUTH_PAGE_CODES: readonly PageCode[] = [PAGE_CODE.authFailed, PAGE_CODE.notLoggedIn];
const PERMISSION_PAGE_CODES: readonly PageCode[] = [PAGE_CODE.forbidden];
const TIMEOUT_PAGE_CODES: readonly PageCode[] = [PAGE_CODE.timeout];
const PARSE_PAGE_CODES: readonly PageCode[] = [
  PAGE_CODE.parse,
  PAGE_CODE.shape,
  PAGE_CODE.pathMissing,
  PAGE_CODE.tooLarge,
  PAGE_CODE.refMissing,
];
const INVALID_REQUEST_PAGE_CODES: readonly PageCode[] = [
  PAGE_CODE.tooManySteps,
  PAGE_CODE.tooManyIterations,
  PAGE_CODE.repeatInvalid,
];

function rulesOf(codes: readonly PageCode[], dataCode: DataErrorCode, blocker?: PageCodeRule['blocker']): PageCodeRule[] {
  return codes.map((code) => (blocker === undefined ? { code, dataCode } : { code, dataCode, blocker }));
}

export const PAGE_CODE_RULES: readonly PageCodeRule[] = [
  ...rulesOf(BROWSER_PAGE_CODES, 'browser'),
  ...rulesOf(AUTH_PAGE_CODES, 'auth', 'auth-required'),
  ...rulesOf(PERMISSION_PAGE_CODES, 'permission-denied', 'permission-denied'),
  ...rulesOf(TIMEOUT_PAGE_CODES, 'timeout'),
  ...rulesOf(PARSE_PAGE_CODES, 'parse'),
  ...rulesOf(INVALID_REQUEST_PAGE_CODES, 'invalid-request'),
];

const RULE_BY_LITERAL: ReadonlyMap<string, PageCodeRule> = new Map(
  PAGE_CODE_RULES.map((rule) => [rule.code, rule]),
);

export function pageCodeRuleOf(pageCode: string): PageCodeRule | undefined {
  return RULE_BY_LITERAL.get(pageCode.trim().toLowerCase());
}

export const PAGE_FIELD = {
  ok: 'ok',
  code: 'code',
  message: 'message',
  hint: 'hint',
  data: 'data',
  text: 'text',
  value: 'value',
  results: 'results',
  steps: 'steps',
  elapsedMs: 'elapsedMs',
} as const;

export const PAGE_SUCCESS_KEYS: readonly string[] = [PAGE_FIELD.data, PAGE_FIELD.text, PAGE_FIELD.value];

export const PAGE_REF_SOURCE = '\\{\\{\\s*([A-Za-z0-9_]+(?:\\.[A-Za-z0-9_]+)*)\\s*\\}\\}';

export const PAGE_REF = new RegExp(PAGE_REF_SOURCE, 'g');

export const PAGE_LIMITS = {
  maxSteps: 32,
  defaultTimeoutMs: DATA_DEFAULT_TIMEOUT_MS,
} as const;

export function pageRefusalScript(codeExpr: string): string {
  return `{ ${PAGE_FIELD.ok}: false, ${PAGE_FIELD.code}: ${codeExpr} }`;
}

export function pageFailureScript(codeExpr: string, messageExpr: string): string {
  return `{ ${PAGE_FIELD.ok}: false, ${PAGE_FIELD.code}: ${codeExpr}, ${PAGE_FIELD.message}: ${messageExpr} }`;
}

export function pageSuccessScript(key: 'data' | 'text' | 'value', valueExpr: string): string {
  return `{ ${PAGE_FIELD.ok}: true, ${PAGE_FIELD[key]}: ${valueExpr} }`;
}
