import { opencliResultOf } from '../cli/opencli-wire.js';

export { isPermissionPageCode, pageBlockerOf as blockerOf } from '@dsh-workbench/shared/host';

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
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