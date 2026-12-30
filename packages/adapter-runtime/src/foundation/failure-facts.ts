import type { DataErrorCode } from '@dsh-workbench/shared/host-internal/base';
import { pageBlockerOf } from '@dsh-workbench/shared/host-internal/data';

export type FailureBlocker = 'auth-required' | 'permission-denied';

export function blockerOfCode(code: string): FailureBlocker | undefined {
  return pageBlockerOf(code);
}

export function blockerHintOf(blocker: FailureBlocker): string {
  return blocker === 'auth-required' ? '去登录一次，再重试' : '这个账号没有权限';
}

export function dataErrorCodeOfFailure(code: string): DataErrorCode {
  if (code === 'auth-required') return 'auth';
  if (code === 'permission-denied') return 'permission-denied';
  if (code === 'cli-timeout') return 'timeout';
  if (code === 'cli-bad-output') return 'parse';
  return 'command';
}
