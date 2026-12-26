import { opencliResultOf } from '../cli/opencli-wire.js';

export const AUTH_CODES = new Set([
  'NOT_LOGGED_IN',
  'NOT_LOGIN',
  'AUTH_FAILED',
  'AUTH_REQUIRED',
  'UNAUTHENTICATED',
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
]);

export const PERMISSION_CODES = new Set(['FORBIDDEN', 'PERMISSION_DENIED', 'NO_PERMISSION', 'EACCES']);

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function blockerOf(code: string): 'auth-required' | 'permission-denied' | undefined {
  const normalized = code.trim().toUpperCase().replace(/-/g, '_');
  if (normalized === '') return undefined;
  const matches = (set: Set<string>): boolean =>
    [...set].some((one) => normalized === one || normalized.endsWith(`_${one}`));
  if (matches(PERMISSION_CODES)) return 'permission-denied';
  if (matches(AUTH_CODES) || normalized.includes('UNAUTH')) return 'auth-required';
  return undefined;
}

export function urlOf(stdout: string): string {
  const lines = stdout
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one !== '');
  const first = (lines[0] ?? '').replace(/^url:\s*/i, '').trim();
  const bare = first.replace(/^["']+|["']+$/g, '');
  if (bare.startsWith('{')) {
    const parsed = asRecord(opencliResultOf(bare));
    const url = parsed === undefined ? '' : textOf(parsed['url']);
    if (url !== '') return url;
  }
  return bare;
}